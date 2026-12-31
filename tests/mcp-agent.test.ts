import { describe, it, expect } from 'vitest';
import { OUTILS_GROUPES } from '../src/mcp/outils-groupes';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { sha256Hex } from '../src/lib/signature';
import { nouveauJeton, PREFIXE_ACCES } from '../src/oauth/jetons';
import { signSession } from '../src/auth/token';
import type { ApiKeyLookup } from '../src/auth/api-key-store.pg';
import type { AccesOauthResolu, AccesOauthLookup } from '../src/oauth/store.pg';
import type { EmailIdentity, UserAuthStore } from '../src/auth/store';
import { OUTILS, type CablageMcp, type DepsMcp } from '../src/mcp/outils';
import { GardeUsageMemoire } from './aide/usage';
import { OUTILS_NUMERO } from '../src/mcp/outils-numero';
import { OUTILS_EVENEMENTS } from '../src/mcp/outils-evenements';
import { OUTILS_MODELES } from '../src/mcp/outils-modeles';
import { OUTILS_OFFRE } from '../src/mcp/outils-offre';
import { OUTILS_COMPTE } from '../src/mcp/outils-compte';
import { OUTILS_EQUIPE } from '../src/mcp/outils-equipe';
import { OUTILS_GESTES_NUMERO } from '../src/mcp/outils-numero-gestes';
import { OUTILS_WEBHOOKS_ENTRANTS } from '../src/mcp/outils-webhooks-entrants';
import { OUTILS_EMAIL } from '../src/mcp/outils-email';
import { OUTILS_FORMULAIRES } from '../src/mcp/outils-formulaires';
import { OUTILS_AUTOMATIONS } from '../src/mcp/outils-automations';
import { OUTILS_EDITEUR_SCENARIOS } from '../src/mcp/outils-editeur-scenarios';
import { OUTILS_MEDIAS } from '../src/mcp/outils-medias';
import { OUTILS_SEGMENTS } from '../src/mcp/outils-segments';
import { OUTILS_CAMPAGNES } from '../src/mcp/outils-campagnes';
import { OUTILS_GESTION_CAMPAGNES } from '../src/mcp/outils-campagnes-gestion';
import { OUTILS_CHAMPS } from '../src/mcp/outils-champs';
import { OUTILS_SHOPIFY } from '../src/mcp/outils-shopify';
import { OUTILS_KLAVIYO } from '../src/mcp/outils-klaviyo';
import { OUTILS_RCS } from '../src/mcp/outils-rcs';
import { OUTILS_HUBSPOT, OUTILS_HUBSPOT_DONNEES, OUTILS_HUBSPOT_LIGNES } from '../src/mcp/outils-hubspot';
import { OUTILS_CHAINE } from '../src/mcp/outils-chaine';
import { OUTILS_PERFORMANCE_LAB } from '../src/mcp/outils-performance-lab';
import { OUTILS_PUBLICITES } from '../src/mcp/outils-publicites';
import { OUTILS_WOOCOMMERCE } from '../src/mcp/outils-woocommerce';
import { OUTILS_CALENDLY } from '../src/mcp/outils-calendly';
import { OUTILS_GOOGLE_SHEETS } from '../src/mcp/outils-google-sheets';
import { OUTILS_AGENT_META } from '../src/mcp/outils-agent-meta';
import { OUTILS_SUPPRESSION } from '../src/mcp/outils-suppression';
import { descriptionBuyCredit, saisieBuyCredit, type DepsAgentMcp } from '../src/mcp/outils-agent';
import { MESSAGE_OPERATIONS_LOURDES } from '../src/auth/plafond-partage';
import type { AgentComplet, AgentResume, PatchAgent } from '../src/agent/agent-store';
import { ContactInconnuChange, LabelAgentDejaPris } from '../src/agent/agent-store';
import type { OutilsAgentDep } from '../src/http/agent-tools';
import { ficheVide, fichePatchSchema } from '../src/agent/fiche';
import { LANGUES, type Langue } from '../web/lib/partage/langues';
import { MENTIONS_IA, langueDeLaMention, saisieDeCreation, saisieDeModification } from '../src/agent/gestion';
import { CreditInsuffisantPourCle } from '../src/agent/provisionner-cle';
import {
  saisieDeFiche, saisieDeListeDeFiches, saisieDeSite, saisieDeSuppression, saisieDeTexteDocument,
  type DepsConnaissance,
} from '../src/agent/connaissance';
import { saisieDEssai, type DepsEssai } from '../src/agent/essai';
import { saisieDOutilsSurs, saisieRegleTransfert } from '../src/agent/reglages';
import { MODES_TRANSFERT, type ModeTransfert } from '../src/agent/disponibilite-equipe';
import { MODELES_CHOISIS, MODELE_AGENT_CLAUDE_CODE } from '../src/agent/modeles';
import type { DepsAchatCreditIa } from '../src/stripe/paiement';
import type { ReponseStripe, TransportStripe } from '../src/stripe/client';
import { OFFRES_RECHARGE, type OffreRecharge } from '../src/stripe/offres';
import type { OutilComplet } from '../src/agent/catalog';
import type { LigneHistorique } from '../src/reglages/historique';
import type { ModeRepondeur } from '../src/repondeur/mode';
import type { FicheAEcrire, FicheConnaissance, SourceFiche } from '../src/agent/knowledge';
import type { ContexteAgentComplet, GatewayBrainDeps } from '../src/agent/brain.gateway';
import { creerResolveurSimulation } from '../src/agent/resolvers/simulation';
import { cleApiDeTest, aucunClient, aucunNumeroGele } from './aide/cle-api';
import { contactsV1Muets } from './aide/contacts-v1';
import { bornesDesChamps, bornesZod, champsDe, muettes, type Borne } from './aide/bornes-zod';
import { jamaisDesabonne } from './consentement';
import { mcpAgenceInerte, creditIaPrepaye, creditWhatsappInerte, journalMuet, mcpNumeroInerte, mcpAttenteInerte, mcpAgentMetaInerte, mcpDerouleInerte, mcpPrerequisInerte, mcpEvenementsInertes, mcpChiffresInertes, mcpMessagesInertes, mcpOffreInerte, mcpCampagnesInertes, mcpChampsInertes, mcpFichesInertes, mcpInboxInertes, mcpAgentReglagesInertes, mcpConnecteursInertes, mcpAppelsInertes, mcpServeursMcpInertes, mcpSuppressionInerte, mcpShopifyInerte, mcpKlaviyoInerte, mcpRcsInerte, mcpHubspotInerte, mcpChaineInerte, mcpTableauxInerte, mcpPublicitesInerte, mcpWoocommerceInerte, mcpCalendlyInerte, mcpGoogleSheetsInerte, mcpFilInerte, mcpJournalMuet, mcpMisesEnLigneInertes, mcpEtiquettesInertes, mcpInerte, mcpWidgetsInertes, scenariosApiInerte } from './routes-inertes';
import { SANS_MCP } from './outils-mcp';
import { AUCUN_GESTE, GESTE_MUET } from './gestes';
import { offresToutOuvert, filiereApiSeule, aucunPremierMessage } from './gardes';
import { OUTILS_SCENARIOS } from '../src/mcp/outils-scenarios';
import { OUTILS_MISE_EN_LIGNE } from '../src/mcp/outils-mise-en-ligne';
import { OUTILS_PREREQUIS } from '../src/mcp/outils-prerequis';
import { OUTILS_FICHES } from '../src/mcp/outils-fiches';
import { OUTILS_INBOX } from '../src/mcp/outils-inbox';
import { accepter } from '../src/mise-en-ligne/mise-en-ligne';
import { QUITTE_MBA } from '../src/mise-en-ligne/repondeur';
import { ADMIN as ADMIN_CLIC, monter as monterOui } from './mise-en-ligne-fixtures';
import { budgetMessagesMuet } from './aide/budget-messages';

/**
 * LES OUTILS MCP DE L'AGENT IA ET DU CRÉDIT (lot 8a, livraison B), montés par `buildServer` derrière la vraie garde
 * de clé d'API et de jeton OAuth.
 *
 * Ce que ces tests protègent, et qui ne se voit pas à la lecture :
 *  1. 🔴 Une clé d'API ne VOIT ni n'APPELLE aucun outil qui exige une personne (spec, section 2) : une clé `mcp:write`
 *     branchée comme connecteur d'un agent qui lit des messages de clients ne doit pas pouvoir, sur une injection,
 *     modifier un agent ou ouvrir un paiement. Le refus est celui d'un outil inconnu.
 *  2. 🔴 Le plafond des opérations coûteuses est celui de la CONSOLE, la même instance et la même clé : le serveur MCP
 *     ne contourne pas les opérations lourdes par minute.
 *  3. 🔴 Chaque outil appelle la fonction de la console avec l'espace du jeton, jamais d'un argument ; un refus garde
 *     la phrase de l'écran ET ses détails (les manques, le code d'un paiement) ; la personne signe.
 *  4. 🔴 `update_agent` n'écrit que ce que la spec permet : les plafonds de coût et la mention d'IA passent par la
 *     même fonction (`modifierAgent`) côté console, et un modèle ne doit pas pouvoir les relever.
 *  5. Toute borne que la console applique est annoncée dans le schéma de l'outil, avec la même valeur.
 */
const AG = '11111111-1111-4111-8111-111111111111';
const AG_NEUF = '33333333-3333-4333-8333-333333333333';
/** Le scénario publié que le mode « scenario » de set_default_responder désigne (RC6). */
const WF_MCP = '55555555-5555-4555-8555-555555555555';
const PERSONNE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SECRET = 'secret-de-test-mcp-agent';

const CLE_ECRITURE = cleApiDeTest('mcp_agent_ecriture');
const JETON = nouveauJeton(PREFIXE_ACCES);
const JETON_LECTURE = nouveauJeton(PREFIXE_ACCES);
const JETON_T2 = nouveauJeton(PREFIXE_ACCES);

class FaussesCles implements ApiKeyLookup {
  async findActiveByHash(hash: string) {
    return hash === sha256Hex(CLE_ECRITURE) ? { id: 'k1', tenantId: 't1', scopes: ['mcp:read', 'mcp:write'] } : null;
  }
  async touchLastUsed() { /* sans objet */ }
}

/** Trois jetons : l'admin de t1 en lecture et écriture, le même en lecture seule, et l'admin d'un autre espace. */
class FauxJetons implements AccesOauthLookup {
  async resoudreAcces(empreinte: string): Promise<AccesOauthResolu | null> {
    const base = { autorisationId: 'a1', userId: PERSONNE, valide: true, tenantStatus: 'active', horsOffre: null, client: { id: 'https://claude.ai/oauth/claude-code-client-metadata', hote: null, nom: null } };
    if (empreinte === JETON.empreinte) return { ...base, tenantId: 't1', scopes: ['mcp:read', 'mcp:write'] };
    if (empreinte === JETON_LECTURE.empreinte) return { ...base, tenantId: 't1', scopes: ['mcp:read'] };
    if (empreinte === JETON_T2.empreinte) return { ...base, tenantId: 't2', scopes: ['mcp:read', 'mcp:write'] };
    return null;
  }
}

/** La fiche telle que les outils la rendent : sans `reglesTransfert`, champ mort que le prompt ne lit plus (essai 369). */
function sansRegleMorte<F extends { reglesTransfert?: unknown }>(f: F): Omit<F, 'reglesTransfert'> {
  const { reglesTransfert: _morte, ...reste } = f;
  return reste;
}

const FICHE_COMPLETE = {
  ...ficheVide(),
  objectif: 'Cerner le besoin puis proposer un essai.',
  reglesTransfert: 'Dès qu’on parle de remboursement.',
  sorties: [{ code: 'besoin_cerne', label: 'Besoin cerné' }],
};

/** L'identifiant de la n-ième action posée par le faux catalogue : un UUID, comme `delete_agent_action` l'exige. */
const ID_ACTION = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const outil = (handler: string, actif: boolean): OutilComplet => ({
  ...SANS_MCP, ...AUCUN_GESTE(),
  id: `id-${handler}`, tenantId: 't1', origin: 'mba', name: `mba_${handler}`,
  title: handler, description: 'd', nePasUtiliser: '', params: [], binding: { handler },
  sourceId: null, requestId: null, nature: 'integre' as const, outputPaths: [], risk: 'read',
  timeoutMs: 8000, maxBytes: 16384, autonome: false, actif, activeLe: actif ? '2026-10-03T10:00:00.000Z' : null,
  autonomeLe: null, inappelable: null,
});

const fiche = (i: number): FicheConnaissance => ({
  id: `f${i}`, titre: `Fiche ${i}`, corps: `${'x'.repeat(300)}${i}`, source: { type: 'page', url: 'https://exemple.fr/tarifs' },
  sourceUrl: 'https://exemple.fr/tarifs', derniereLectureAt: '2026-10-03T10:00:00.000Z', updatedAt: '2026-10-03T10:00:00.000Z',
});

/** Un Stripe simulé : le prix relu, puis le client et la session créés. Aucun appel ne part. */
class FauxStripe implements TransportStripe {
  private readonly reponses: ReponseStripe[] = [
    { status: 200, json: { id: 'cus_A' } },
    { status: 200, json: { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' } },
  ];
  async post(): Promise<ReponseStripe> {
    const r = this.reponses.shift();
    if (!r) throw new Error('appel non prévu');
    return r;
  }
  /** Aucun arrêt d'abonnement dans ces cas : un appel serait une régression. */
  async delete(): Promise<ReponseStripe> {
    throw new Error('arrêt d’abonnement non prévu');
  }
  async get(url: string): Promise<ReponseStripe> {
    const id = url.slice(url.lastIndexOf('/') + 1);
    const centimes: Record<string, number> = { price_5: 500, price_10: 1_000, price_50: 5_000, price_100: 10_000 };
    return { status: 200, json: { id, unit_amount: centimes[id] ?? 0, currency: 'eur', tax_behavior: 'exclusive' } };
  }
}

/** Le contexte que le cerveau lit, et sa réponse : le vrai bac à sable, sans réseau (comme `tests/agent-essai.test.ts`). */
const CONTEXTE: ContexteAgentComplet = {
  modele: 'modele-test',
  mentionIa: 'Vous échangez avec un assistant automatique.', mentionIaFrequence: 'session' as const,
  sorties: [{ code: 'fini', label: 'Fini' }],
  contenu: { ...ficheVide(), objectif: 'Aider.' },
  outilsActifs: [],
  plafonds: { maxAppelsOutils: 12, budgetMicroEur: 30_000 },
  contactInconnu: 'tous',
};

interface Options {
  /** Le plafond des opérations coûteuses, par minute. 0 (défaut) le coupe. */
  couteux?: number;
  statut?: AgentComplet['status'];
  fichesConnaissance?: number;
  solde?: number;
  creditInsuffisant?: boolean;
  /** La langue de la personne connectée. */
  langue?: Langue;
  payeurAutorise?: boolean;
  /** Les offres de recharge sans prix sur l'instance (`STRIPE_PRIX_REFILL_*` vide). */
  prixVides?: OffreRecharge[];
  /** L'agent de Meta est allumé sur l'espace (lot 5, le répondeur). */
  mbaAllume?: boolean;
  /** L'agent IA déjà répondeur de l'espace. */
  repondeurAgentId?: string | null;
  outilsPoses?: OutilComplet[];
  fiches?: FicheConnaissance[];
  /** La mention d'IA de l'agent : la phrase française relue par défaut. */
  mentionIa?: string;
  /** Ce que l'agent fait pour un contact inconnu : « lecture_seule » par défaut, comme un agent neuf (B10, livraison 7g-2). */
  contactInconnu?: AgentComplet['contactInconnu'];
  /** Un administrateur change le contact inconnu juste après la PREMIÈRE lecture de l'agent (la course de la relecture de la 7g-2). */
  contactInconnuChangeApresLecture?: AgentComplet['contactInconnu'];
}

/** Un libellé déjà porté par un autre agent de l'espace : l'index unique refuse (B10, livraison 7g-2). */
const LABEL_PRIS = 'Accueil';

function monter(o: Options & { usage?: GardeUsageMemoire } = {}) {
  let course = o.contactInconnuChangeApresLecture;
  let agent: AgentComplet = {
    id: AG, label: 'Conseiller', status: o.statut ?? 'draft',
    mentionIa: o.mentionIa ?? 'Vous échangez avec un assistant automatique.', modele: 'modele-config',
    maxTours: 8, maxAppelsOutils: 12, budgetMicroEur: 30_000, inactiviteMinutes: 30,
    contactInconnu: o.contactInconnu ?? 'lecture_seule', transfertMode: null, contenu: FICHE_COMPLETE, ficheVersion: 4,
  };
  const cap = {
    lectures: [] as string[],
    creations: [] as Array<{ tenant: string; label: string; modele: string }>,
    patches: [] as Array<{ tenant: string; patch: PatchAgent }>,
    historique: [] as LigneHistorique[],
    ajouts: [] as string[],
    activations: [] as Array<{ id: string; par: string }>,
    /** Les modifications d'outils (la cible d'une action, son titre) et les retraits. */
    patchesOutils: [] as Array<{ id: string; patch: Record<string, unknown> }>,
    retraits: [] as string[],
    fichesCreees: [] as Array<{ tenant: string; fiche: FicheAEcrire }>,
    supprimees: [] as string[],
    journal: [] as Array<{ tenant: string; cible: string; acteurId: string | null }>,
    remplacements: [] as Array<{ tenant: string; source: SourceFiche; n: number }>,
    lecturesDeSite: [] as string[],
    debits: [] as Array<{ tenant: string; montant: number; note: string }>,
    payeurs: [] as string[],
    modes: [] as Array<{ tenant: string; mode: ModeTransfert }>,
    heures: [] as Array<{ tenant: string; heures: Record<string, unknown> }>,
    fuseaux: [] as Array<{ tenant: string; fuseau: string }>,
    oublis: [] as string[],
    allumages: [] as string[],
    vidages: [] as string[],
    /** Chaque réglage écrit : l'agent pour le mode `agent`, le scénario et son délai pour `scenario`, le mode sinon. */
    repondeurs: [] as string[],
  };
  const poses = [...(o.outilsPoses ?? [])];
  /** Les réglages de l'espace qui portent le répondeur : un seul objet, que les deux portes lisent et écrivent. */
  const reglagesRepondeur: {
    mbaEnabled: boolean; repondeurMode: ModeRepondeur; repondeurAgentId: string | null; repondeurWorkflowId: string | null;
    repondeurAdresseId: string | null; repondeurDelaiScenarioS: number; repondeurAgentPlage: 'toujours' | 'ferme';
  } = {
    mbaEnabled: o.mbaAllume === true,
    repondeurMode: o.repondeurAgentId ? 'agent' : (o.mbaAllume === true ? 'mba' : 'equipe'),
    repondeurAgentId: o.repondeurAgentId ?? null, repondeurWorkflowId: null, repondeurAdresseId: null, repondeurDelaiScenarioS: 86400,
    repondeurAgentPlage: 'toujours',
  };

  const gestion: DepsAgentMcp['gestion'] = {
    audit: journalMuet,
    agents: {
      listToutes: async (t): Promise<AgentResume[]> => {
        cap.lectures.push(t);
        return t === 't1' ? [{ id: AG, label: agent.label, status: agent.status, sorties: agent.contenu.sorties, modele: agent.modele }] : [];
      },
      complet: async (t, id) => {
        if (t !== 't1' || id !== AG) return null;
        const lu = agent;
        if (course !== undefined) { agent = { ...agent, contactInconnu: course }; course = undefined; }
        return lu;
      },
      create: async (t, label, mentionIa, modele) => {
        cap.creations.push({ tenant: t, label, modele });
        return { ...agent, id: AG_NEUF, label, status: 'draft', mentionIa, modele, contenu: ficheVide(), ficheVersion: 1 };
      },
      patch: async (t, id, patch) => {
        if (t !== 't1' || id !== AG) return null;
        if (patch.label === LABEL_PRIS) throw new LabelAgentDejaPris();
        // Comme la base : le verrou du contact inconnu mord quand la valeur a changé depuis la lecture.
        if (patch.contactInconnuAttendu !== undefined && agent.contactInconnu !== patch.contactInconnuAttendu) throw new ContactInconnuChange();
        cap.patches.push({ tenant: t, patch });
        const { contenu, ficheVersionAttendue: _v, contactInconnuAttendu: _c, ...colonnes } = patch;
        agent = { ...agent, ...colonnes, contenu: { ...agent.contenu, ...(contenu ?? {}) }, ficheVersion: agent.ficheVersion + (contenu ? 1 : 0) };
        return agent;
      },
    },
    modeleParDefaut: 'modele-config',
    etatPourLint: async (t, id) => (t === 't1' && id === AG ? {
      fiche: agent.contenu, fichesConnaissance: o.fichesConnaissance ?? 3,
      outilsActifs: 2, handlersActifs: ['chercher_connaissance', 'terminer'], outilsMcpDebranches: [],
    } : null),
    ...(o.creditInsuffisant ? { assurerCleModele: async () => { throw new CreditInsuffisantPourCle(100); } } : {}),
    historique: { ecrire: async (_t, l) => { cap.historique.push(l); } },
    langueDeLaPersonne: async (t, userId) => (t === 't1' && userId !== null ? o.langue ?? 'fr' : 'fr'),
    oublierRepondeur: async (_t, id) => {
      cap.oublis.push(id);
      if (reglagesRepondeur.repondeurAgentId !== id) return false;
      reglagesRepondeur.repondeurAgentId = null;
      return true;
    },
    credits: {
      historique: async () => [{ id: 'm1', deltaMicroEur: 50_000_000, raison: 'achat', jour: null, at: '2026-10-03T09:00:00.000Z', paiementId: 'cs_1', facture: true }],
    },
    creditIa: creditIaPrepaye(o.solde ?? 1_234_567),
    modelesProposes: async () => MODELES_CHOISIS.slice(0, 2).map((m) => ({ ...m, prixEntree: 0.1, prixSortie: 0.4 })),
  };

  const connaissance: DepsConnaissance = {
    connaissance: {
      lister: async (t, id) => (t === 't1' && id === AG ? (o.fiches ?? []) : []),
      creer: async (t, id, f) => {
        if (t !== 't1' || id !== AG) return null;
        cap.fichesCreees.push({ tenant: t, fiche: f });
        return { ...fiche(cap.fichesCreees.length), titre: f.titre, corps: f.corps, source: { type: 'manuel' } };
      },
      modifier: async () => null,
      supprimer: async (t, id, ficheId) => {
        if (t !== 't1' || id !== AG) return false;
        cap.supprimees.push(ficheId);
        return true;
      },
      remplacerSource: async (t, id, source, fiches) => {
        if (t !== 't1' || id !== AG) return null;
        cap.remplacements.push({ tenant: t, source, n: fiches.length });
        return { retirees: 0, ecrites: fiches.length };
      },
    },
    journaliserSuppression: async (t, _a, l) => { cap.journal.push({ tenant: t, cible: l.cible, acteurId: l.acteurId }); },
    fetchUrl: async (url) => {
      cap.lecturesDeSite.push(url);
      return { status: 200, contentType: 'text/html', body: '<html><body><h1>Tarifs</h1><p>Le cottage deux personnes coûte 89 euros la nuit, petit-déjeuner compris, toute l’année.</p></body></html>' };
    },
  };

  const cerveau: GatewayBrainDeps = {
    client: {
      completer: async () => ({
        texte: 'Bonjour !', appelsOutils: [], finish: 'stop',
        usage: { tokensIn: 10, tokensOut: 5, tokensCaches: 0, coutDollars: 0.25 }, generationId: null,
      }),
    },
    contexte: async () => CONTEXTE,
    commissionPour: async () => 0,
    outils: {
      catalogue: { byName: async () => null, listActifs: async () => [] },
      journal: { ouvrir: async () => '', clore: async () => {} },
      resolveurs: { mba: creerResolveurSimulation({ connaissance: { chercher: async () => [] } }) },
      sessions: { compterAppel: async () => {} },
      executerGeste: GESTE_MUET,
    },
  };
  const essai: DepsEssai = {
    essais: { lister: async () => [], ecrire: async () => {}, purger: async () => 0 },
    cerveau,
    disponible: true,
    acces: { acces: async () => ((o.solde ?? 1_234_567) > 0 ? 'ok' as const : 'epuise' as const) },
    debiter: async (t, montant, note) => { cap.debits.push({ tenant: t, montant, note }); },
  };

  const prixDe = (offre: OffreRecharge, id: string) => (o.prixVides?.includes(offre) ? '' : id);
  const paiement: DepsAchatCreditIa = {
    stripe: {
      cle: 'rk_test_fausse', livemode: false,
      prix: {
        refill_5: prixDe('refill_5', 'price_5'), refill_10: prixDe('refill_10', 'price_10'),
        refill_50: prixDe('refill_50', 'price_50'), refill_100: prixDe('refill_100', 'price_100'),
      },
      transport: new FauxStripe(),
      pageCredit: 'https://console.exemple/parametres/credit', pageAgence: 'https://console.test/agence', pageClaude: 'https://console.exemple/paiement-recu',
    },
    clients: { clientDe: async () => null, retenirClient: async (_t, _l, c) => c },
    payeurAutorise: async (userId) => { cap.payeurs.push(userId); return o.payeurAutorise ?? true; },
    creditIllimite: async () => false, estAgence: async () => false,
  };

  const agentIa: DepsAgentMcp = {
    gestion,
    connaissance,
    essai,
    paiement,
    creditWhatsapp: creditWhatsappInerte,
    outils: {
      listToutes: async (_t, id) => (id === AG ? poses : []),
      ajouter: async (_t, id, x) => {
        cap.ajouts.push(x.handler);
        if (id !== AG) return null;
        // Comme la pose du serveur : le nom donné, la cible dans `binding` ; une action a son propre identifiant.
        const neuf: OutilComplet = {
          ...outil(x.handler, false), name: x.name,
          ...(x.cible ? { binding: { ...x.cible } } : {}),
          ...(x.handler === 'declencher_action' ? { id: ID_ACTION(poses.length) } : {}),
        };
        poses.push(neuf);
        return neuf;
      },
      activer: async (_t, _a, id, actif, par) => {
        cap.activations.push({ id, par });
        const pose = poses.find((p) => p.id === id);
        return pose ? { ...pose, actif } : { ...outil(id.replace(/^id-/, ''), actif), id };
      },
      patch: async (_t, _a, id, patch) => {
        cap.patchesOutils.push({ id, patch: patch as Record<string, unknown> });
        const pose = poses.find((p) => p.id === id);
        if (!pose) return null;
        Object.assign(pose, patch.title !== undefined ? { title: patch.title } : {}, patch.cible ? { binding: { ...patch.cible } } : {});
        return pose;
      },
      detacher: async (_t, _a, id) => {
        cap.retraits.push(id);
        const i = poses.findIndex((p) => p.id === id);
        if (i < 0) return false;
        poses.splice(i, 1);
        return true;
      },
    },
    actions: { listerDeLaConversation: async () => [] },
    reglages: {
      get: async () => ({ agentTransfertMode: 'business_hours', businessHours: SEMAINE_LUE, timezone: 'Europe/Brussels' }),
      setAgentTransfertMode: async (t, mode) => { cap.modes.push({ tenant: t, mode }); },
      setBusinessHours: async (t, heures) => { cap.heures.push({ tenant: t, heures }); },
      setTimezone: async (t, fuseau) => { cap.fuseaux.push({ tenant: t, fuseau }); },
    },
    repondeur: {
      agents: { complet: (t, id) => gestion.agents.complet(t, id) },
      scenarios: {
        getById: async (id, t) => (t === 't1' && id === WF_MCP ? { id: WF_MCP, name: 'Bienvenue', graph: { nodes: [{ id: 'n', type: 'tag', position: { x: 0, y: 0 }, data: {} }], edges: [] }, rayon: 'general' as const } : null),
        listResume: async () => [],
      },
      reglages: {
        get: async () => ({ ...reglagesRepondeur }),
        setRepondeur: async (_t, c) => {
          cap.repondeurs.push(c.mode === 'agent' ? c.agentId : c.mode === 'scenario' ? `${c.workflowId}/${c.delaiS}` : c.mode);
          reglagesRepondeur.repondeurMode = c.mode;
          reglagesRepondeur.repondeurAgentId = c.mode === 'agent' ? c.agentId : null;
          reglagesRepondeur.repondeurWorkflowId = c.mode === 'scenario' ? c.workflowId : null;
        },
      },
      gatewayDisponible: true,
      activation: {
        numeroDuTenant: async () => 'pn1',
        eligible: async () => true,
        ecrireChezMeta: async (t) => { cap.allumages.push(t); },
        ecrireDrapeau: async (_t, enabled) => { reglagesRepondeur.mbaEnabled = enabled; },
        alignerAudience: async () => {},
      },
      liste: { toutRetirer: async (t) => { cap.vidages.push(t); return { retires: 2, refuses: 0 }; } },
      adresses: { lire: async () => null, lister: async () => [] },
      historique: { ecrire: async (_t, l) => { cap.historique.push(l); } },
      fils: { reprendreLesFilsDeMeta: async () => 0 },
      offres: offresToutOuvert,
    },
  };

  /**
   * Le oui de mise en ligne (CSM, lot 2, B1) : son magasin en mémoire, et le MÊME répondeur que les outils, comme le câblage
   * de `src/index.ts`. La personne du jeton prépare, un administrateur clique (`ADMIN_CLIC`).
   */
  const oui = monterOui();
  oui.deps.repondeur = agentIa.repondeur;
  oui.store.admins.add(PERSONNE);

  const mcp: CablageMcp = {
    paroleDe: async () => null,
    agence: mcpAgenceInerte,
    budgetMessages: budgetMessagesMuet,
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
    misesEnLigne: oui.deps,
    estDesabonne: jamaisDesabonne,
    inbox: {
      ...mcpInerte,
      listConversations: async () => [],
      getConversationContext: async () => null,
      getDerniersMessages: async () => [],
      recordOutbound: async () => {},
    },
    repo: { getTenantPhoneNumberId: async () => null },
    sendReply: async () => 'wamid',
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
    },
    listerMembres: async () => [],
    scenariosApi: scenariosApiInerte,
    ...mcpEtiquettesInertes,
    ...mcpWidgetsInertes,
    agentIa,
    // Le câblage de l'onglet Outils (B10, livraison 7g-3, `add_agent_tool`) : le MÊME faux catalogue que l'agent, les règles
    // d'arrêt de sa fiche.
    branchementAppels: {
      outils: agentIa.outils as unknown as OutilsAgentDep,
      requetes: { parId: async () => null },
      sortiesDeLAgent: async (t, id) => (t === 't1' && id === AG ? agent.contenu.sorties : null),
    },
  };
  const aucunCompte: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
  const server = buildServer({
    queue: new FakeQueue(),
    auth: { users: aucunCompte, secret: SECRET },
    plafonds: { couteuxParMinute: o.couteux ?? 0, apiParMinute: 100_000, apiParHeure: 100_000 },
    ...(o.usage ? { usage: o.usage } : {}),
    // La connaissance de la console, le MÊME objet : c'est ce qui prouve que le plafond est partagé.
    agentKnowledge: connaissance,
    v1: { apiKeys: new FaussesCles(), oauth: new FauxJetons(), clients: aucunClient, gelNumeros: aucunNumeroGele, contacts: contactsV1Muets(), mcp },
  });
  return { server, cap, agent: () => agent, oui };
}

type Serveur = ReturnType<typeof monter>['server'];
const entetes = (bearer: string) => ({ 'content-type': 'application/json', authorization: `Bearer ${bearer}` });

async function appeler(server: Serveur, bearer: string, nom: string, args: Record<string, unknown> = {}) {
  const res = await server.inject({
    method: 'POST', url: '/mcp', headers: entetes(bearer),
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: nom, arguments: args } },
  });
  const b = res.json<{ result?: { content?: Array<{ text: string }>; isError?: boolean }; error?: { message: string } }>();
  const texte = b.result?.content?.[0]?.text ?? '';
  return { texte, isError: b.result?.isError === true, erreurRpc: b.error?.message, json: () => JSON.parse(texte) as Record<string, any> };
}

/** Un outil tel que `tools/list` le décrit à ce jeton. */
async function decrire(server: Serveur, bearer: string, nom: string) {
  const res = await server.inject({ method: 'POST', url: '/mcp', headers: entetes(bearer), payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
  type Decrit = { name: string; description: string; inputSchema: { properties: Record<string, { enum?: string[] }> } };
  return res.json<{ result: { tools: Decrit[] } }>().result.tools.find((t) => t.name === nom)!;
}

async function lister(server: Serveur, bearer: string): Promise<string[]> {
  const res = await server.inject({ method: 'POST', url: '/mcp', headers: entetes(bearer), payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
  return res.json<{ result: { tools: Array<{ name: string }> } }>().result.tools.map((t) => t.name).sort();
}

/**
 * Les outils de la connexion du numéro (lot 3c), des webhooks sortants (lot 12), la création d'un modèle (lot 13), la clé
 * et le Pro d'une Free (offres v2), les campagnes depuis l'assistant (2026-10-20), le blocage d'un contact (2026-10-22) et
 * la suppression de contacts en masse (2026-10-26) exigent aussi une personne : ils ont leur fichier,
 * `tests/mcp-numero.test.ts`, `tests/mcp-evenements.test.ts`, `tests/mcp-serveur.test.ts` (les modèles),
 * `tests/mcp-offre.test.ts`, `tests/mcp-tag-contacts.test.ts` (et ses voisins), `tests/mcp-block-contact.test.ts`,
 * `tests/mcp-suppression.test.ts`, `tests/mcp-mise-en-ligne.test.ts` (le oui de mise en ligne) et
 * `tests/mcp-outils-prerequis.test.ts` (les prérequis d’une mise en service, CSM B7) et `tests/mcp-fiches.test.ts` (les
 * étiquettes et la création d'un contact, CSM B10), et `tests/mcp-webhooks-entrants.test.ts` (les webhooks entrants, CSM
 * B10, livraison 7a). L'état de Calendly (tâche 9 du plan Calendly) : `tests/mcp-calendly.test.ts`. Le RCS (lot 7, livraison 7.6) :
 * `tests/mcp-rcs.test.ts`.
 */
const OUTILS_DU_NUMERO = new Set([
  ...[
    ...OUTILS_NUMERO, ...OUTILS_EVENEMENTS, ...OUTILS_MODELES, ...OUTILS_OFFRE, ...OUTILS_COMPTE, ...OUTILS_EQUIPE, ...OUTILS_GESTES_NUMERO, ...OUTILS_CAMPAGNES, ...OUTILS_GESTION_CAMPAGNES, ...OUTILS_CHAMPS, ...OUTILS_SHOPIFY, ...OUTILS_KLAVIYO, ...OUTILS_RCS, ...OUTILS_HUBSPOT, ...OUTILS_HUBSPOT_LIGNES, ...OUTILS_HUBSPOT_DONNEES, ...OUTILS_CHAINE, ...OUTILS_CALENDLY, ...OUTILS_GOOGLE_SHEETS,
    // WooCommerce (lot 2b) : `tests/mcp-woocommerce.test.ts`.
    ...OUTILS_WOOCOMMERCE,
    ...OUTILS_SUPPRESSION, ...OUTILS_SCENARIOS, ...OUTILS_MISE_EN_LIGNE, ...OUTILS_PREREQUIS, ...OUTILS_FICHES, ...OUTILS_INBOX,
    ...OUTILS_WEBHOOKS_ENTRANTS, ...OUTILS_EMAIL, ...OUTILS_FORMULAIRES, ...OUTILS_AUTOMATIONS, ...OUTILS_EDITEUR_SCENARIOS,
    // La médiathèque (B10, livraison 7e-2) : `tests/mcp-medias.test.ts`.
    ...OUTILS_MEDIAS,
    // Les segments enregistrés (B10, livraison 7g-5) : `tests/mcp-segments-enregistres.test.ts`.
    ...OUTILS_SEGMENTS,
    // Les groupes de l'Inbox (plan du 2026-12-02, lot 2) : `tests/mcp-outils-groupes.test.ts`.
    ...OUTILS_GROUPES,
    // L'agent de Meta (lot 7 du CSM, livraison 7.1) : `tests/mcp-outils-agent-meta.test.ts`.
    ...OUTILS_AGENT_META,
    // Le Performance Lab et Mes tableaux (lot 7 du CSM, livraison 7.12) : `tests/mcp-performance-lab.test.ts`.
    ...OUTILS_PERFORMANCE_LAB,
    // Les publicités (lot 7 du CSM, livraison 7.14) : `tests/mcp-publicites.test.ts`.
    ...OUTILS_PUBLICITES,
  ].map((o) => o.nom),
  'block_contact',
  // Supprimer une bulle (B10, livraison 7e-2) : `tests/mise-en-ligne-widgets.test.ts`.
  'delete_widget',
]);
const EXIGENT_PERSONNE = OUTILS.filter((o) => o.exigePersonne === true && !OUTILS_DU_NUMERO.has(o.nom)).map((o) => o.nom);

/** Les heures que rendent les réglages de l'espace (B10, livraison 7e-2) : celles que `get_business_hours` lit. */
const SEMAINE_LUE = {
  '0': { closed: true, open: '', close: '' }, '1': { closed: false, open: '08:30', close: '17:00' },
  '2': { closed: false, open: '08:30', close: '17:00' }, '3': { closed: false, open: '08:30', close: '12:00' },
  '4': { closed: false, open: '08:30', close: '17:00' }, '5': { closed: false, open: '08:30', close: '16:00' },
  '6': { closed: true, open: '', close: '' },
};

/** Des arguments valides pour chaque outil de l'agent : ce qu'un appel qui passerait la garde ferait. */
/** Une semaine d'ouverture : fermé le dimanche et le samedi, 9 h à 18 h en semaine. */
const SEMAINE = {
  0: { closed: true }, 1: { open: '09:00', close: '18:00' }, 2: { open: '09:00', close: '18:00' },
  3: { open: '09:00', close: '18:00' }, 4: { open: '09:00', close: '18:00' }, 5: { open: '09:00', close: '18:00' },
  6: { closed: true },
};

const ARGS: Record<string, Record<string, unknown>> = {
  list_agents: {},
  get_agent: { agent_id: AG },
  create_agent: { label: 'Accueil' },
  update_agent: { agent_id: AG, ton: 'Chaleureux.' },
  set_agent_limits: { agent_id: AG, max_turns: 10 },
  set_agent_tools: { agent_id: AG, outils: ['terminer'] },
  activate_agent: { agent_id: AG, active: true },
  test_agent: { agent_id: AG, messages: [{ role: 'user', content: 'Bonjour' }] },
  list_knowledge: { agent_id: AG },
  add_knowledge: { agent_id: AG, fiches: [{ titre: 'Horaires', corps: 'Ouvert de 9 h à 18 h.' }] },
  delete_knowledge: { agent_id: AG, ids: ['44444444-4444-4444-8444-444444444444'] },
  preview_site: { agent_id: AG, url: 'https://exemple.fr/tarifs', portee: 'page' },
  import_site: { agent_id: AG, url: 'https://exemple.fr/tarifs' },
  import_document_text: { agent_id: AG, nom: 'Tarifs.txt', texte: 'Le cottage deux personnes coûte 89 euros la nuit, petit-déjeuner compris, toute l’année.' },
  set_transfer_mode: { mode: 'never' },
  set_business_hours: { hours: SEMAINE },
  set_agent_action: { agent_id: AG, nom: 'Résiliation', champs: [{ code: 'contrat', libelle: 'Numéro de contrat', type: 'texte' }] },
  delete_agent_action: { agent_id: AG, action_id: '55555555-5555-4555-8555-555555555555' },
  set_default_responder: { agent_id: AG },
  get_credit: {},
  buy_credit: { offre: 'refill_50' },
  // Les réglages de l'agent IA (B10, livraison 3a) : leurs écritures exigent une personne, comme les autres.
  update_agent_tool: { agent_id: AG, tool_id: '66666666-6666-4666-8666-666666666666', enabled: true },
  // Poser un outil à cible (B10, livraison 7g-3), au nom d'une personne comme set_agent_tools.
  add_agent_tool: { agent_id: AG, outil: 'poser_tag', cible: { tag: 'vip' } },
  set_ai_disclosure: { frequency: 'session' },
  update_knowledge: { agent_id: AG, fiche_id: '44444444-4444-4444-8444-444444444444', titre: 'Horaires' },
  delete_agent: { agent_id: AG },
  // Les systèmes connectés (B10, livraison 4a) : des écritures au nom d'une personne, comme celles de l'agent.
  list_connector_systems: {},
  create_connector_system: { label: 'CRM', base_url: 'https://api.client.fr', auth: 'none' },
  update_connector_system: { system_id: '55555555-5555-4555-8555-555555555555', label: 'CRM' },
  delete_connector_system: { system_id: '55555555-5555-4555-8555-555555555555' },
  test_connector_system: { system_id: '55555555-5555-4555-8555-555555555555' },
  // Les appels (B10, livraison 4b).
  list_connector_calls: {},
  create_connector_call: { system_id: '55555555-5555-4555-8555-555555555555', label: 'Commande', methode: 'GET', chemin: '/commandes' },
  update_connector_call: { call_id: '66666666-6666-4666-8666-666666666666', label: 'Commande' },
  delete_connector_call: { call_id: '66666666-6666-4666-8666-666666666666' },
  test_connector_call: { call_id: '66666666-6666-4666-8666-666666666666' },
  attach_connector_call: {
    agent_id: AG, call_id: '66666666-6666-4666-8666-666666666666', nature: 'pousse', name: 'commande', title: 'Commande',
    description: 'Quand le client demande sa commande.', ne_pas_utiliser: 'Sinon.',
  },
  // Les serveurs MCP (B10, livraison 4c).
  list_mcp_servers: {},
  create_mcp_server: { label: 'Notion', base_url: 'https://mcp.client.fr/mcp' },
  delete_mcp_server: { server_id: '77777777-7777-4777-8777-777777777777' },
  list_mcp_server_tools: { server_id: '77777777-7777-4777-8777-777777777777' },
  preview_mcp_import: { server_id: '77777777-7777-4777-8777-777777777777' },
  import_mcp_tools: { server_id: '77777777-7777-4777-8777-777777777777' },
  update_mcp_tool: { server_id: '77777777-7777-4777-8777-777777777777', tool_id: '88888888-8888-4888-8888-888888888888', risk: 'write' },
  set_mcp_tool_proposed: { tool_id: '88888888-8888-4888-8888-888888888888', propose: true },
};

/** Les traces d'écriture et de lecture des dépendances de l'agent, mises bout à bout : vides = rien n'a été touché. */
const touche = (cap: ReturnType<typeof monter>['cap']) => Object.entries(cap).filter(([, v]) => v.length > 0).map(([k]) => k);

describe('🔴 la personne requise : une clé d’API ne voit ni n’appelle les outils qui écrivent au nom de quelqu’un', () => {
  it('quarante-cinq outils : quatre lectures sans personne, quarante et un outils qui l’exigent (le répondeur, les horaires, les actions, les limites, les réglages de 3a, la pose d’un outil à cible, la suppression, les systèmes connectés, leurs appels et les serveurs MCP compris)', () => {
    const agent = OUTILS.filter((o) => Object.hasOwn(ARGS, o.nom));
    expect(agent.map((o) => o.nom).sort()).toEqual(Object.keys(ARGS).sort());
    expect(agent.filter((o) => o.exigePersonne !== true).map((o) => o.nom).sort())
      .toEqual(['get_agent', 'get_credit', 'list_agents', 'list_knowledge']);
    expect(EXIGENT_PERSONNE.sort()).toEqual(agent.filter((o) => o.exigePersonne === true).map((o) => o.nom).sort());
  });

  it('🔴 une clé mcp:write ne les LISTE pas, et leur appel est refusé comme celui d’un outil inconnu, sans rien toucher', async () => {
    const { server, cap } = monter();
    const visibles = await lister(server, CLE_ECRITURE);
    // La clé est bien résolue : elle voit les lectures de l'agent et toutes les écritures qui n'exigent personne.
    expect(visibles).toEqual(OUTILS.filter((o) => o.exigePersonne !== true).map((o) => o.nom).sort());
    expect(visibles).toContain('get_credit');
    const fantome = await appeler(server, CLE_ECRITURE, 'outil_qui_n_existe_pas');
    for (const nom of EXIGENT_PERSONNE) {
      expect(visibles, nom).not.toContain(nom);
      const r = await appeler(server, CLE_ECRITURE, nom, ARGS[nom]);
      expect(r.erreurRpc, nom).toBe(fantome.erreurRpc!.replace('outil_qui_n_existe_pas', nom));
    }
    expect(touche(cap)).toEqual([]);
    await server.close();
  });

  it('un jeton OAuth les voit tous ; un jeton de lecture voit preview_site, et aucune écriture', async () => {
    const { server } = monter();
    expect(await lister(server, JETON.brut)).toEqual(OUTILS.map((o) => o.nom).sort());
    const lecture = await lister(server, JETON_LECTURE.brut);
    expect(lecture).toEqual(OUTILS.filter((o) => o.scope === 'mcp:read').map((o) => o.nom).sort());
    expect(lecture).toContain('preview_site');
    await server.close();
  });
});

describe('🔴 le plafond des opérations coûteuses est celui de la console', () => {
  it('au-delà de sa borne : un refus isError lisible, qui dit quand réessayer, et la fonction n’est pas appelée', async () => {
    const { server, cap } = monter({ couteux: 2 });
    for (let i = 0; i < 2; i++) expect((await appeler(server, JETON.brut, 'add_knowledge', ARGS.add_knowledge)).isError).toBe(false);
    const r = await appeler(server, JETON.brut, 'add_knowledge', ARGS.add_knowledge);
    expect(r.erreurRpc, 'un refus, pas une panne de protocole').toBeUndefined();
    expect(r.isError).toBe(true);
    expect(r.texte).toMatch(new RegExp(`^${MESSAGE_OPERATIONS_LOURDES} \\(réessayer dans \\d+ s\\)$`));
    expect(cap.fichesCreees).toHaveLength(2);
    await server.close();
  });

  it('🔴 MÊME instance, MÊME clé : deux aperçus depuis l’onglet, et le troisième, par Claude, est refusé ; un autre espace garde le sien', async () => {
    const { server, cap } = monter({ couteux: 2 });
    const session = await signSession({ userId: PERSONNE, tenantId: 't1', role: 'admin' }, SECRET);
    for (let i = 0; i < 2; i++) {
      const res = await server.inject({
        method: 'POST', url: `/tenants/t1/agents/${AG}/knowledge/apercu`, headers: entetes(session), payload: { url: 'https://exemple.fr/tarifs' },
      });
      expect(res.statusCode, 'la route de la console passe').toBe(200);
    }
    const parClaude = await appeler(server, JETON.brut, 'preview_site', ARGS.preview_site);
    expect(parClaude.isError).toBe(true);
    expect(parClaude.texte).toContain(MESSAGE_OPERATIONS_LOURDES);
    expect(cap.lecturesDeSite, 'la troisième lecture n’a pas eu lieu').toHaveLength(2);
    // L'espace voisin compte à part : son appel atteint la fonction, qui le refuse pour SON agent inconnu.
    const voisin = await appeler(server, JETON_T2.brut, 'preview_site', ARGS.preview_site);
    expect(voisin.texte).not.toContain(MESSAGE_OPERATIONS_LOURDES);
    await server.close();
  });

  it('chacun des neuf outils coûteux le consomme, et aucun autre (l’aperçu et l’import d’un serveur MCP compris, B10, livraison 4c)', async () => {
    const couteux = ['test_agent', 'add_knowledge', 'delete_knowledge', 'preview_site', 'import_site', 'import_document_text', 'buy_credit', 'preview_mcp_import', 'import_mcp_tools'];
    for (const nom of Object.keys(ARGS)) {
      const { server, cap } = monter({ couteux: 1 });
      await appeler(server, JETON.brut, nom, ARGS[nom]);
      const avant = JSON.stringify(cap);
      const second = await appeler(server, JETON.brut, nom, ARGS[nom]);
      const refuse = second.texte.includes(MESSAGE_OPERATIONS_LOURDES);
      expect(refuse, nom).toBe(couteux.includes(nom));
      // Le plafond se consomme AVANT la fonction : refusé, l'appel n'a rien débité, rien écrit, rien lu.
      if (refuse) expect(JSON.stringify(cap), `${nom} : rien n'est touché quand le plafond refuse`).toBe(avant);
      await server.close();
    }
  });
});

describe('les outils de l’agent appellent les fonctions de la console, dans l’espace du jeton', () => {
  it('🔴 create_agent : l’espace vient du jeton, jamais des arguments ; ni plafonds ni texte de mention d’IA rendus, sa seule langue', async () => {
    const { server, cap } = monter();
    // Un `tenantId` glissé est une clé hors schéma : refusée par le serveur, rien n'est créé (2026-11-04).
    const glisse = await appeler(server, JETON.brut, 'create_agent', { label: 'Accueil', tenantId: 't2' });
    expect(glisse.isError).toBe(true);
    expect(glisse.texte).toMatch(/^paramètre inconnu : tenantId \(create_agent accepte /);
    expect(cap.creations).toEqual([]);
    const r = await appeler(server, JETON.brut, 'create_agent', { label: 'Accueil' });
    expect(r.isError).toBe(false);
    // Le modèle des agents de Claude Code, et non le défaut du serveur (`modele-config`) que garde la console.
    expect(cap.creations).toEqual([{ tenant: 't1', label: 'Accueil', modele: MODELE_AGENT_CLAUDE_CODE }]);
    expect(r.json().agent).toEqual({
      id: AG_NEUF, label: 'Accueil', status: 'draft', modele: MODELE_AGENT_CLAUDE_CODE, fiche: sansRegleMorte(ficheVide()), fiche_version: 1, mention_ia: 'fr',
    });
    await server.close();
  });

  it('🔴 la mention d’IA en anglais (2026-10-22) : une phrase relue, à la création comme à la modification ; jamais un texte libre', async () => {
    const neuf = monter();
    const cree = await appeler(neuf.server, JETON.brut, 'create_agent', { label: 'Support', mention_ia_langue: 'en' });
    expect(cree.json().agent).toMatchObject({ label: 'Support', mention_ia: 'en' });
    await neuf.server.close();

    const { server, cap } = monter();
    const r = await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, mention_ia_langue: 'en' });
    expect(r.isError, r.texte).toBe(false);
    expect(cap.patches).toEqual([{ tenant: 't1', patch: { mentionIa: 'You are chatting with an automated assistant.' } }]);
    expect(r.json().agent).toMatchObject({ mention_ia: 'en' });
    for (const langue of ['nl', 'Vous parlez à un robot.', 42]) {
      const refus = await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, mention_ia_langue: langue });
      expect(refus.isError, String(langue)).toBe(true);
      expect(refus.texte, String(langue)).toMatch(/^mention_ia_langue/);
    }
    expect(cap.patches).toHaveLength(1);
    await server.close();
  });

  it('🔴 sans langue donnée, la mention part dans celle de la personne qui crée ; la langue donnée l’emporte (2026-12-31)', async () => {
    const { server } = monter({ langue: 'de' });
    const sienne = await appeler(server, JETON.brut, 'create_agent', { label: 'Empfang' });
    expect(sienne.json().agent).toMatchObject({ mention_ia: 'de' });
    const choisie = await appeler(server, JETON.brut, 'create_agent', { label: 'Accoglienza', mention_ia_langue: 'it' });
    expect(choisie.json().agent).toMatchObject({ mention_ia: 'it' });
    await server.close();
  });

  it('🔴 une phrase relue par langue de la console, toutes différentes, chacune relue dans sa langue', () => {
    expect(Object.keys(MENTIONS_IA).sort()).toEqual([...LANGUES].sort());
    for (const l of LANGUES) expect(langueDeLaMention(MENTIONS_IA[l]), l).toBe(l);
  });

  it('🔴 une mention d’IA écrite dans la console se lit « personnalisee », et une autre modification la garde telle quelle', async () => {
    const PERSO = 'Je suis l’assistant de la boutique, un conseiller prend le relais sur demande.';
    expect(langueDeLaMention(PERSO)).toBe('personnalisee');
    expect(langueDeLaMention('')).toBe('personnalisee');
    expect(langueDeLaMention(` ${MENTIONS_IA.en} `)).toBe('en');
    expect(langueDeLaMention(MENTIONS_IA.fr)).toBe('fr');
    const { server, cap } = monter({ mentionIa: PERSO });
    const lu = await appeler(server, JETON.brut, 'get_agent', { agent_id: AG });
    expect(lu.json().agent).toMatchObject({ mention_ia: 'personnalisee' });
    const r = await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, ton: 'Chaleureux.', fiche_version: 4 });
    expect(r.isError, r.texte).toBe(false);
    expect(cap.patches).toHaveLength(1);
    expect(cap.patches[0]!.patch).not.toHaveProperty('mentionIa');
    expect(r.json().agent).toMatchObject({ mention_ia: 'personnalisee' });
    await server.close();
  });

  it('create_agent sans crédit : la phrase de la console, qui dit quoi faire', async () => {
    const { server, cap } = monter({ creditInsuffisant: true });
    const r = await appeler(server, JETON.brut, 'create_agent', { label: 'Accueil' });
    expect(r.isError).toBe(true);
    expect(r.texte).toMatch(/^crédit insuffisant pour créer un agent/);
    expect(cap.creations).toEqual([]);
    await server.close();
  });

  it('🔴 update_agent REFUSE ce que la spec ne lui ouvre pas (plafonds, mention d’IA en texte libre, statut, fiche brute), et n’écrit rien', async () => {
    const { server, cap } = monter();
    for (const interdit of [{ maxTours: 20 }, { budgetMicroEur: 100_000_000 }, { mentionIa: 'x' }, { status: 'active' }, { contenu: { objectif: 'z' } }, { contactInconnu: 'tous' }]) {
      const r = await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, ...interdit });
      expect(r.isError, JSON.stringify(interdit)).toBe(true);
      expect(r.texte, JSON.stringify(interdit)).toContain(`champ non modifiable par cet outil : ${Object.keys(interdit)[0]}`);
      // Les limites d'une conversation ont leur outil (2026-10-23) : le refus y renvoie.
      expect(r.texte, JSON.stringify(interdit)).toContain('set_agent_limits');
    }
    expect(cap.patches).toEqual([]);
    await server.close();
  });

  it('🔴 update_agent écrit le libellé et le nom que l’agent se donne (B10, livraison 7g-2), par modifierAgent, signés « mcp »', async () => {
    const { server, cap } = monter();
    const r = await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, label: 'Conseiller vente', nom: 'Léa' });
    expect(r.isError, r.texte).toBe(false);
    expect(cap.patches).toEqual([{ tenant: 't1', patch: { label: 'Conseiller vente', contenu: { nom: 'Léa' } } }]);
    expect(cap.historique).toHaveLength(1);
    expect(cap.historique[0]).toMatchObject({ element: 'fiche_agent', origine: 'mcp', acteurId: PERSONNE, libelle: 'Fiche de l’agent : libellé, nom' });
    expect(r.json().agent).toMatchObject({ label: 'Conseiller vente', fiche: { nom: 'Léa' } });
    // Le libellé seul : la fiche n'est pas touchée (aucun `contenu`), et un nom vide efface celui que l'agent se donnait.
    await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, label: 'Conseiller' });
    expect(cap.patches.at(-1)).toEqual({ tenant: 't1', patch: { label: 'Conseiller' } });
    await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, nom: '' });
    expect(cap.patches.at(-1)).toEqual({ tenant: 't1', patch: { contenu: { nom: '' } } });
    await server.close();
  });

  it('🔴 update_agent : un libellé déjà pris est un conflit, et rien n’est écrit ; un libellé vide ou trop long est refusé', async () => {
    const { server, cap } = monter();
    const pris = await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, label: LABEL_PRIS });
    expect(pris.isError).toBe(true);
    expect(pris.texte).toBe('un agent porte déjà ce nom');
    for (const label of ['   ', 'x'.repeat(121)]) {
      expect((await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, label })).isError, label).toBe(true);
    }
    expect((await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, nom: 'x'.repeat(81) })).isError).toBe(true);
    expect(cap.patches).toEqual([]);
    expect(cap.historique).toEqual([]);
    await server.close();
  });

  it('🔴 update_agent écrit la fiche, le modèle et le verrou par modifierAgent, et la ligne d’historique est signée « mcp » par la personne', async () => {
    const { server, cap } = monter();
    const modele = MODELES_CHOISIS[1]!.id;
    const sorties = [{ code: 'rdv_pris', label: 'Rendez-vous pris' }];
    const r = await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, ton: 'Chaleureux.', sorties, modele, fiche_version: 4 });
    expect(r.isError, r.texte).toBe(false);
    expect(cap.patches).toEqual([{ tenant: 't1', patch: { contenu: { ton: 'Chaleureux.', sorties }, modele, ficheVersionAttendue: 4 } }]);
    expect(cap.historique).toHaveLength(1);
    expect(cap.historique[0]).toMatchObject({ element: 'fiche_agent', origine: 'mcp', acteurId: PERSONNE, surfaceId: AG });
    expect(r.json().agent).toMatchObject({ fiche_version: 5, modele });
    expect(r.json().agent).not.toHaveProperty('budgetMicroEur');
    await server.close();
  });

  it('🔴 update_agent : la règle de transfert devient l’outil « Passer la main », posé, ACTIVÉ, jamais écrite dans la fiche (2026-11-25)', async () => {
    const { server, cap } = monter();
    const r = await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, reglesTransfert: 'Dès qu’on parle de remboursement.', ton: 'Chaleureux.' });
    expect(r.isError, r.texte).toBe(false);
    expect(cap.ajouts).toEqual(['escalader']);
    expect(cap.activations).toEqual([{ id: 'id-escalader', par: PERSONNE }]);
    expect(cap.patchesOutils).toEqual([{ id: 'id-escalader', patch: { description: 'Dès qu’on parle de remboursement.' } }]);
    // La fiche ne reçoit que le reste : le champ de transfert n'y est plus écrit.
    expect(cap.patches).toEqual([{ tenant: 't1', patch: { contenu: { ton: 'Chaleureux.' } } }]);
    await server.close();
  });

  it('🔴 update_agent : une fiche refusée ne laisse pas l’outil réécrit derrière elle', async () => {
    const { server, cap } = monter();
    // Un modèle hors liste fait refuser l'écriture de la fiche : la règle de transfert, écrite APRÈS, ne part pas.
    const r = await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, reglesTransfert: 'Sur demande.', modele: 'openai/gpt-maison' });
    expect(r.isError).toBe(true);
    expect(cap.ajouts).toEqual([]);
    expect(cap.patchesOutils).toEqual([]);
    await server.close();
  });

  it('update_agent : la règle de transfert SEULE ne touche pas la fiche, et une règle vide est refusée', async () => {
    const { server, cap } = monter();
    const r = await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, reglesTransfert: 'Sur demande.' });
    expect(r.isError, r.texte).toBe(false);
    expect(cap.patches).toEqual([]);
    expect(cap.patchesOutils).toEqual([{ id: 'id-escalader', patch: { description: 'Sur demande.' } }]);
    expect((await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, reglesTransfert: '   ' })).isError).toBe(true);
    await server.close();
  });

  it('update_agent : un modèle hors liste et un agent d’un autre espace sont refusés avec la phrase de la console', async () => {
    const { server, cap } = monter();
    expect((await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, modele: 'openai/gpt-maison' })).texte).toMatch(/^modèle inconnu/);
    expect((await appeler(server, JETON_T2.brut, 'update_agent', { agent_id: AG, ton: 'x' })).texte).toBe('agent introuvable');
    expect(cap.patches).toEqual([]);
    await server.close();
  });

  it('🔴 set_agent_limits écrit les trois limites par la porte de la console, signées « mcp » par la personne, et les rend', async () => {
    const { server, cap } = monter();
    const r = await appeler(server, JETON.brut, 'set_agent_limits', { agent_id: AG, max_turns: 12, max_tool_calls: 30, budget_eur: 0.5 });
    expect(r.isError, r.texte).toBe(false);
    expect(cap.patches).toEqual([{ tenant: 't1', patch: { maxTours: 12, maxAppelsOutils: 30, budgetMicroEur: 500_000 } }]);
    expect(cap.historique).toHaveLength(1);
    expect(cap.historique[0]).toMatchObject({ element: 'fiche_agent', origine: 'mcp', acteurId: PERSONNE, surfaceId: AG });
    expect(r.json()).toEqual({
      agent_id: AG, limites: { max_turns: 12, max_tool_calls: 30, budget_eur: 0.5, inactivity_minutes: 30, unknown_contact: 'lecture_seule' },
    });
    // Une seule limite : les deux autres ne sont pas écrites.
    await appeler(server, JETON.brut, 'set_agent_limits', { agent_id: AG, max_tool_calls: 0 });
    expect(cap.patches.at(-1)).toEqual({ tenant: 't1', patch: { maxAppelsOutils: 0 } });
    await server.close();
  });

  it('🔴 set_agent_limits : budget_eur à null retire la limite de crédit (le maximum de la fiche), que get_agent relit null', async () => {
    const { server, cap } = monter();
    const r = await appeler(server, JETON.brut, 'set_agent_limits', { agent_id: AG, budget_eur: null });
    expect(r.isError, r.texte).toBe(false);
    expect(cap.patches).toEqual([{ tenant: 't1', patch: { budgetMicroEur: 100_000_000 } }]);
    expect(r.json().limites).toEqual({ max_turns: 8, max_tool_calls: 12, budget_eur: null, inactivity_minutes: 30, unknown_contact: 'lecture_seule' });
    expect((await appeler(server, JETON.brut, 'get_agent', { agent_id: AG })).json().limites.budget_eur).toBeNull();
    await server.close();
  });

  it('🔴 set_agent_limits règle l’inactivité et resserre le contact inconnu (B10, livraison 7g-2), par la porte de la console', async () => {
    const { server, cap } = monter();
    const r = await appeler(server, JETON.brut, 'set_agent_limits', { agent_id: AG, inactivity_minutes: 120, unknown_contact: 'aucun_outil' });
    expect(r.isError, r.texte).toBe(false);
    // Le contact inconnu s'écrit sur la valeur lue (le verrou de la relecture de la 7g-2).
    expect(cap.patches).toEqual([{ tenant: 't1', patch: { inactiviteMinutes: 120, contactInconnu: 'aucun_outil', contactInconnuAttendu: 'lecture_seule' } }]);
    expect(cap.historique[0]).toMatchObject({ element: 'fiche_agent', origine: 'mcp', acteurId: PERSONNE });
    expect(r.json().limites).toMatchObject({ inactivity_minutes: 120, unknown_contact: 'aucun_outil' });
    // get_agent relit les deux.
    expect((await appeler(server, JETON.brut, 'get_agent', { agent_id: AG })).json().limites).toMatchObject({ inactivity_minutes: 120, unknown_contact: 'aucun_outil' });
    // Reposer la même valeur, la plus fermée, reste permis.
    expect((await appeler(server, JETON.brut, 'set_agent_limits', { agent_id: AG, unknown_contact: 'aucun_outil' })).isError).toBe(false);
    await server.close();
  });

  it('🔴 le contact inconnu s’écrit sur la valeur LUE : un administrateur qui le change entre-temps fait refuser l’écriture (409, relecture de la 7g-2)', async () => {
    // Claude lit « tous » et veut « lecture_seule » ; entre la lecture et l'écriture, un administrateur l'a fermé à « aucun_outil ».
    const { server, cap } = monter({ contactInconnu: 'tous', contactInconnuChangeApresLecture: 'aucun_outil' });
    const r = await appeler(server, JETON.brut, 'set_agent_limits', { agent_id: AG, unknown_contact: 'lecture_seule' });
    expect(r.isError).toBe(true);
    expect(r.texte).toMatch(/le contact inconnu de cet agent a changé entre-temps/);
    expect(cap.patches, 'rien n’est rouvert').toEqual([]);
    await server.close();
  });

  it('🔴 set_agent_limits n’OUVRE jamais le contact inconnu : « tous », et toute valeur plus ouverte que l’actuelle, renvoient à la console sans rien écrire', async () => {
    // Fermé par un administrateur : rouvrir les outils de lecture se fait dans la console.
    const ferme = monter({ contactInconnu: 'aucun_outil' });
    const r = await appeler(ferme.server, JETON.brut, 'set_agent_limits', { agent_id: AG, unknown_contact: 'lecture_seule', max_turns: 10 });
    expect(r.isError).toBe(true);
    expect(r.texte).toMatch(/ne fait que se resserrer, et cet agent est à « aucun_outil »/);
    expect(ferme.cap.patches, 'pas même la limite donnée avec').toEqual([]);
    await ferme.server.close();
    // « tous » : refusé même sur un agent que la console a déjà ouvert à tous, avec l'onglet où il se règle ; Claude, lui,
    // peut le resserrer.
    for (const resserre of ['lecture_seule', 'aucun_outil'] as const) {
      const { server, cap } = monter({ contactInconnu: 'tous' });
      const tous = await appeler(server, JETON.brut, 'set_agent_limits', { agent_id: AG, unknown_contact: 'tous' });
      expect(tous.isError, resserre).toBe(true);
      expect(tous.texte).toMatch(/« tous » .* se règle dans la console, onglet Périmètre et garde-fous/);
      expect(cap.patches).toEqual([]);
      expect((await appeler(server, JETON.brut, 'set_agent_limits', { agent_id: AG, unknown_contact: resserre })).isError, resserre).toBe(false);
      expect(cap.patches).toEqual([{ tenant: 't1', patch: { contactInconnu: resserre, contactInconnuAttendu: 'tous' } }]);
      await server.close();
    }
  });

  it('set_agent_limits refuse sans rien écrire : aucune limite, hors bornes, un montant illisible, un agent d’un autre espace', async () => {
    const { server, cap } = monter();
    expect((await appeler(server, JETON.brut, 'set_agent_limits', { agent_id: AG })).texte).toMatch(/au moins une limite/);
    for (const faux of [
      { max_turns: 0 }, { max_turns: 21 }, { max_turns: 2.5 }, { max_tool_calls: -1 }, { max_tool_calls: 61 },
      { budget_eur: 0 }, { budget_eur: 0.009 }, { budget_eur: 100.01 }, { budget_eur: '5' }, { budget_eur: {} },
      { inactivity_minutes: 0 }, { inactivity_minutes: 1441 }, { inactivity_minutes: 2.5 }, { inactivity_minutes: '30' },
      { unknown_contact: 'aucun' }, { unknown_contact: null },
    ]) {
      const r = await appeler(server, JETON.brut, 'set_agent_limits', { agent_id: AG, ...faux });
      expect(r.isError, JSON.stringify(faux)).toBe(true);
    }
    expect((await appeler(server, JETON_T2.brut, 'set_agent_limits', { agent_id: AG, max_turns: 10 })).texte).toBe('agent introuvable');
    expect(cap.patches).toEqual([]);
    await server.close();
  });

  it('🔴 update_agent qui viderait l’objectif d’un agent ACTIF : refusé, et le refus DIT ce qu’il introduirait', async () => {
    const { server, cap } = monter({ statut: 'active' });
    const r = await appeler(server, JETON.brut, 'update_agent', { agent_id: AG, objectif: '' });
    expect(r.isError).toBe(true);
    expect(r.texte).toContain('agent actif : cette modification le rendrait incomplet');
    expect(r.texte, 'les détails du refus partent avec la phrase').toContain('L’objectif de l’agent est vide');
    expect(cap.patches).toEqual([]);
    await server.close();
  });

  it('🔴 activate_agent : un agent incomplet est refusé AVEC la liste des manques ; complet, il est activé au nom de la personne', async () => {
    const incomplet = monter({ fichesConnaissance: 0 });
    const r = await appeler(incomplet.server, JETON.brut, 'activate_agent', { agent_id: AG, active: true });
    expect(r.isError).toBe(true);
    expect(r.texte).toMatch(/^agent incomplet\n/);
    expect(JSON.parse(r.texte.split('\n')[1]!)).toEqual({
      manques: [{ onglet: 'connaissance', message: 'La base de connaissance est vide : l’agent transférerait toutes les questions de fond.' }],
    });
    expect(incomplet.cap.patches).toEqual([]);
    await incomplet.server.close();

    const complet = monter();
    const ok = await appeler(complet.server, JETON.brut, 'activate_agent', { agent_id: AG, active: true });
    expect(ok.isError, ok.texte).toBe(false);
    expect(ok.json().agent.status).toBe('active');
    expect(complet.cap.historique[0]).toMatchObject({ origine: 'mcp', acteurId: PERSONNE, apres: { status: 'active' } });
    // `active` absent ou mal formé : refusé, plutôt qu'une désactivation silencieuse.
    expect((await appeler(complet.server, JETON.brut, 'activate_agent', { agent_id: AG, active: 'oui' })).isError).toBe(true);
    await complet.server.close();
  });

  it('🔴 set_agent_tools : envoyer_bloc est refusé ; les quatre outils sûrs sont ajoutés et activés au nom de la personne', async () => {
    const { server, cap } = monter({ outilsPoses: [outil('terminer', true)] });
    const refuse = await appeler(server, JETON.brut, 'set_agent_tools', { agent_id: AG, outils: ['chercher_connaissance', 'envoyer_bloc'] });
    expect(refuse.isError).toBe(true);
    expect(refuse.texte).toContain('outils acceptés : terminer, chercher_connaissance, lire_contact, escalader');
    expect(cap.ajouts).toEqual([]);
    const r = await appeler(server, JETON.brut, 'set_agent_tools', { agent_id: AG, outils: ['terminer', 'chercher_connaissance'] });
    expect(r.isError, r.texte).toBe(false);
    expect(cap.ajouts).toEqual(['chercher_connaissance']);
    expect(cap.activations).toEqual([{ id: 'id-chercher_connaissance', par: PERSONNE }]);
    expect(r.json().outils).toEqual([
      { code: 'terminer', nom: 'mba_terminer', actif: true },
      { code: 'chercher_connaissance', nom: 'mba_chercher_connaissance', actif: true },
    ]);
    await server.close();
  });

  it('🔴 set_agent_action : une action neuve, posée sous la garde du serveur, nommée, ACTIVÉE au nom de la personne', async () => {
    const { server, cap } = monter();
    const r = await appeler(server, JETON.brut, 'set_agent_action', {
      agent_id: AG, nom: 'Résiliation', consigne: 'Dis-lui que c’est noté.',
      champs: [
        { code: 'contrat', libelle: 'Numéro de contrat', type: 'texte' },
        { code: 'motif', libelle: 'Motif', type: 'liste', valeurs: ['prix', 'autre'] },
      ],
    });
    expect(r.isError, r.texte).toBe(false);
    expect(cap.ajouts).toEqual(['declencher_action']);
    expect(cap.activations).toEqual([{ id: ID_ACTION(0), par: PERSONNE }]);
    expect(cap.patchesOutils).toEqual([{ id: ID_ACTION(0), patch: { title: 'Résiliation' } }]);
    expect(r.json().action).toEqual({
      action_id: ID_ACTION(0), nom_technique: 'action_resiliation', actif: true, nom: 'Résiliation', consigne: 'Dis-lui que c’est noté.',
      champs: [
        { code: 'contrat', libelle: 'Numéro de contrat', type: 'texte' },
        { code: 'motif', libelle: 'Motif', type: 'liste', valeurs: ['prix', 'autre'] },
      ],
    });
    expect(r.json().webhook).toContain('agent.action');
    // get_agent la rend dans « actions », avec son identifiant, et plus parmi les outils.
    const agent = (await appeler(server, JETON.brut, 'get_agent', { agent_id: AG })).json();
    expect(agent.actions.map((a: { action_id: string }) => a.action_id)).toEqual([ID_ACTION(0)]);
    expect(agent.outils.some((o: { code: string }) => o.code === 'declencher_action')).toBe(false);
    await server.close();
  });

  it('🔴 set_agent_action : une cible que le serveur refuse ne pose rien ; modifier vise une ACTION de cet agent, et garde son état', async () => {
    const { server, cap } = monter({ outilsPoses: [outil('terminer', true)] });
    // Une liste sans valeurs : le schéma du serveur la refuse, rien n'est posé.
    const refuse = await appeler(server, JETON.brut, 'set_agent_action', {
      agent_id: AG, nom: 'Résiliation', champs: [{ code: 'motif', libelle: 'Motif', type: 'liste' }],
    });
    expect(refuse.isError).toBe(true);
    expect(refuse.texte).toMatch(/^cible requise/);
    expect(cap.ajouts).toEqual([]);
    // Un outil qui n'est pas une action ne se modifie pas par là.
    const pasUneAction = await appeler(server, JETON.brut, 'set_agent_action', { agent_id: AG, action_id: 'id-terminer', nom: 'X' });
    expect(pasUneAction.isError).toBe(true);
    expect(cap.patchesOutils).toEqual([]);
    // Une action posée, puis modifiée sur son seul nom : le titre change, la consigne et les champs RESTENT (sinon
    // l'application recevrait des fields vides, sans erreur), et l'activation ne bouge pas.
    await appeler(server, JETON.brut, 'set_agent_action', { ...ARGS.set_agent_action, consigne: 'Dis-lui que c’est noté.' });
    cap.activations.length = 0;
    const m = await appeler(server, JETON.brut, 'set_agent_action', { agent_id: AG, action_id: ID_ACTION(1), nom: 'Résiliation du contrat' });
    expect(m.isError, m.texte).toBe(false);
    expect(cap.activations).toEqual([]);
    expect(m.json().action).toMatchObject({
      action_id: ID_ACTION(1), nom: 'Résiliation du contrat', consigne: 'Dis-lui que c’est noté.',
      champs: [{ code: 'contrat', libelle: 'Numéro de contrat', type: 'texte' }],
    });
    // Des champs DONNÉS remplacent la liste entière, y compris par une liste vide.
    const vide = await appeler(server, JETON.brut, 'set_agent_action', { agent_id: AG, action_id: ID_ACTION(1), nom: 'Résiliation', champs: [] });
    expect(vide.json().action).toMatchObject({ champs: [], consigne: 'Dis-lui que c’est noté.' });
    // Un refus dit la règle violée : deux champs du même code.
    const doublon = await appeler(server, JETON.brut, 'set_agent_action', {
      agent_id: AG, nom: 'X', champs: [{ code: 'a', libelle: 'A', type: 'texte' }, { code: 'a', libelle: 'B', type: 'texte' }],
    });
    expect(doublon.texte).toContain('deux champs portent le même code');
    await server.close();
  });

  it('🔴 delete_agent_action : retire une action de cet agent, et jamais un autre outil', async () => {
    // Un outil qui n'est pas une action, sous un VRAI identifiant : c'est le filtre sur le handler qui doit le refuser,
    // pas la forme de l'identifiant (relecture de la livraison C).
    const TERMINER = '66666666-6666-4666-8666-666666666666';
    const { server, cap } = monter({ outilsPoses: [{ ...outil('terminer', true), id: TERMINER }] });
    const pasUneAction = await appeler(server, JETON.brut, 'delete_agent_action', { agent_id: AG, action_id: TERMINER });
    expect(pasUneAction.isError).toBe(true);
    expect(cap.retraits).toEqual([]);
    const posee = (await appeler(server, JETON.brut, 'set_agent_action', ARGS.set_agent_action)).json().action.action_id as string;
    // L'action d'un AUTRE agent : introuvable sur celui-ci.
    const ailleurs = await appeler(server, JETON.brut, 'delete_agent_action', { agent_id: '77777777-7777-4777-8777-777777777777', action_id: posee });
    expect(ailleurs.isError).toBe(true);
    expect(cap.retraits).toEqual([]);
    const r = await appeler(server, JETON.brut, 'delete_agent_action', { agent_id: AG, action_id: posee });
    expect(r.isError, r.texte).toBe(false);
    expect(r.json()).toEqual({ supprimee: true });
    expect(cap.retraits).toEqual([posee]);
    await server.close();
  });

  it('🔴 test_agent : le vrai bac à sable, débité sous la note du serveur MCP, et le coût rendu en euros', async () => {
    const { server, cap } = monter();
    const r = await appeler(server, JETON.brut, 'test_agent', ARGS.test_agent);
    expect(r.isError, r.texte).toBe(false);
    // Premier message d'une conversation neuve, régime « session » : la phrase d'annonce part devant, posée par le code
    // (2026-10-05). Claude voit ce que le contact recevra.
    expect(r.json()).toMatchObject({ texte: 'Vous échangez avec un assistant automatique.\n\nBonjour !', cout_eur: expect.any(Number) });
    expect(cap.debits).toHaveLength(1);
    expect(cap.debits[0]).toMatchObject({ tenant: 't1', note: 'essai depuis le serveur MCP' });
    expect(r.json().cout_eur).toBe(Math.round(cap.debits[0]!.montant / 10_000) / 100);
    // La trace ferme la réponse : le CSM coupe un résultat trop long par la fin, et le coût doit y échapper.
    expect(Object.keys(r.json()).at(-1)).toBe('appels');
    await server.close();
  });

  it('test_agent à solde épuisé : la phrase de la console, et rien n’est débité', async () => {
    const { server, cap } = monter({ solde: 0 });
    const r = await appeler(server, JETON.brut, 'test_agent', ARGS.test_agent);
    expect(r.texte).toBe('solde épuisé : rechargez le compte pour essayer votre agent');
    expect(cap.debits).toEqual([]);
    await server.close();
  });

  it('list_knowledge : un extrait et la provenance, borné, et un agent inconnu est refusé au lieu d’une liste vide', async () => {
    const { server } = monter({ fiches: [fiche(1), fiche(2), fiche(3)] });
    const r = await appeler(server, JETON_LECTURE.brut, 'list_knowledge', { agent_id: AG, limit: 2 });
    expect(r.json()).toMatchObject({ total: 3, tronque: true });
    expect(r.json().fiches[0]).toEqual({
      id: 'f1', titre: 'Fiche 1', extrait: 'x'.repeat(200), caracteres: 301, source: { type: 'page', url: 'https://exemple.fr/tarifs' },
      derniere_lecture: '2026-10-03T10:00:00.000Z',
    });
    expect((await appeler(server, JETON_T2.brut, 'list_knowledge', { agent_id: AG })).texte).toBe('agent introuvable');
    await server.close();
  });

  it('add_knowledge et delete_knowledge : la gestion de la console, et la suppression journalisée au nom de la personne', async () => {
    const { server, cap } = monter();
    const ajout = await appeler(server, JETON.brut, 'add_knowledge', ARGS.add_knowledge);
    expect(ajout.json()).toMatchObject({ ajoutees: 1 });
    expect(cap.fichesCreees).toEqual([{ tenant: 't1', fiche: { titre: 'Horaires', corps: 'Ouvert de 9 h à 18 h.' } }]);
    const trop = await appeler(server, JETON.brut, 'add_knowledge', { agent_id: AG, fiches: Array.from({ length: 51 }, () => ({ titre: 't', corps: 'c' })) });
    expect(trop.texte).toBe('1 à 50 fiches par ajout');
    const suppression = await appeler(server, JETON.brut, 'delete_knowledge', ARGS.delete_knowledge);
    expect(suppression.json()).toEqual({ supprimees: 1, demandees: 1 });
    expect(cap.journal).toEqual([{ tenant: 't1', cible: '44444444-4444-4444-8444-444444444444', acteurId: PERSONNE }]);
    await server.close();
  });

  it('🔴 import_document_text : rangé comme un document, et un caractère nul est refusé avec une phrase lisible', async () => {
    const { server, cap } = monter();
    const r = await appeler(server, JETON.brut, 'import_document_text', ARGS.import_document_text);
    expect(r.isError, r.texte).toBe(false);
    expect(cap.remplacements).toEqual([{ tenant: 't1', source: { type: 'document', nom: 'Tarifs.txt' }, n: 1 }]);
    const nul = await appeler(server, JETON.brut, 'import_document_text', { agent_id: AG, nom: 'b.bin', texte: 'abc\u0000def' });
    expect(nul.erreurRpc, 'un refus, pas une erreur interne').toBeUndefined();
    expect(nul.isError).toBe(true);
    expect(nul.texte).toMatch(/^texte illisible : il contient un caractère nul/);
    expect(cap.remplacements).toHaveLength(1);
    await server.close();
  });

  it('preview_site puis import_site : les gardes d’adresse de la console', async () => {
    const { server, cap } = monter();
    const interne = await appeler(server, JETON.brut, 'preview_site', { agent_id: AG, url: 'http://169.254.169.254/latest/meta-data' });
    expect(interne.texte).toBe('adresse invalide ou non autorisée (http(s) et hôte public attendus)');
    expect(cap.lecturesDeSite).toEqual([]);
    const apercu = await appeler(server, JETON.brut, 'preview_site', ARGS.preview_site);
    expect(apercu.json()).toMatchObject({ portee: 'page', pages: [{ url: 'https://exemple.fr/tarifs', fiches: 1 }] });
    const ailleurs = await appeler(server, JETON.brut, 'import_site', { agent_id: AG, url: 'https://exemple.fr/', pages: ['https://autre-site.fr/'] });
    expect(ailleurs.texte).toBe('aucune adresse importable dans la demande');
    const imp = await appeler(server, JETON.brut, 'import_site', ARGS.import_site);
    expect(imp.json()).toMatchObject({ importees: ['https://exemple.fr/tarifs'], ecrites: 1 });
    expect(cap.remplacements).toEqual([{ tenant: 't1', source: { type: 'page', url: 'https://exemple.fr/tarifs' }, n: 1 }]);
    await server.close();
  });

  it('set_transfer_mode : le réglage de l’espace du jeton, et un mode inconnu est refusé', async () => {
    const { server, cap } = monter();
    expect((await appeler(server, JETON.brut, 'set_transfer_mode', { mode: 'parfois' })).texte).toBe('mode requis (always | business_hours | never)');
    expect((await appeler(server, JETON.brut, 'set_transfer_mode', { mode: 'never' })).json()).toEqual({ mode: 'never' });
    expect(cap.modes).toEqual([{ tenant: 't1', mode: 'never' }]);
    await server.close();
  });

  it('🔴 set_transfer_mode avec agent_id : la fiche de CET agent, par modifierAgent, jamais le réglage de l’espace', async () => {
    const { server, cap } = monter();
    const r = await appeler(server, JETON.brut, 'set_transfer_mode', { mode: 'business_hours', agent_id: AG });
    expect(r.isError, r.texte).toBe(false);
    expect(r.json()).toEqual({ mode: 'business_hours', agent_id: AG });
    expect(cap.patches).toEqual([{ tenant: 't1', patch: { transfertMode: 'business_hours' } }]);
    expect(cap.modes).toEqual([]);
    expect(cap.historique[0]).toMatchObject({ element: 'fiche_agent', origine: 'mcp', surfaceId: AG });
    await server.close();
  });

  it('🔴 set_business_hours : les heures et le fuseau de l’espace du jeton ; une plage fausse est refusée sans rien écrire', async () => {
    const { server, cap } = monter();
    const inversee = { ...SEMAINE, 1: { open: '18:00', close: '09:00' } };
    expect((await appeler(server, JETON.brut, 'set_business_hours', { hours: inversee })).texte).toMatch(/hours invalide/);
    expect((await appeler(server, JETON.brut, 'set_business_hours', { hours: SEMAINE, timezone: 'Lune/Base' })).texte).toMatch(/timezone/);
    expect(cap.heures).toEqual([]);
    expect(cap.fuseaux).toEqual([]);
    const r = (await appeler(server, JETON.brut, 'set_business_hours', { hours: SEMAINE, timezone: 'Europe/Paris' })).json();
    expect(r).toMatchObject({ timezone: 'Europe/Paris' });
    expect(cap.heures).toHaveLength(1);
    expect(cap.heures[0]!.tenant).toBe('t1');
    // Le dimanche fermé reste fermé ; le lundi garde sa plage.
    expect(cap.heures[0]!.heures).toMatchObject({ 0: { closed: true }, 1: { closed: false, open: '09:00', close: '18:00' } });
    expect(cap.fuseaux).toEqual([{ tenant: 't1', fuseau: 'Europe/Paris' }]);
    await server.close();
  });

  it('get_business_hours (B10, livraison 7e-2) : les heures et le fuseau que lisent les réglages, par une clé aussi, sans rien écrire', async () => {
    const { server, cap } = monter();
    const r = await appeler(server, CLE_ECRITURE, 'get_business_hours', {});
    expect(r.isError, r.texte).toBe(false);
    // Un jour fermé se relit { closed: true } : la forme que set_business_hours annonce (relecture de la 7e-2).
    expect(r.json()).toEqual({
      hours: {
        0: { closed: true }, 1: { closed: false, open: '08:30', close: '17:00' }, 2: { closed: false, open: '08:30', close: '17:00' },
        3: { closed: false, open: '08:30', close: '12:00' }, 4: { closed: false, open: '08:30', close: '17:00' },
        5: { closed: false, open: '08:30', close: '16:00' }, 6: { closed: true },
      },
      timezone: 'Europe/Brussels',
    });
    expect(touche(cap)).toEqual([]);
    await server.close();
  });

  it('get_credit : le solde et les mouvements en euros', async () => {
    const { server } = monter({ solde: 1_234_567 });
    expect((await appeler(server, CLE_ECRITURE, 'get_credit')).json()).toEqual({
      solde_eur: 1.23,
      mouvements: [{ at: '2026-10-03T09:00:00.000Z', jour: null, raison: 'achat', montant_eur: 50 }],
    });
    await server.close();
  });

  it('🔴 buy_credit : l’adresse de Stripe et le montant HORS TAXE ; le payeur est la personne ; un refus garde son code', async () => {
    const { server, cap } = monter();
    const r = await appeler(server, JETON.brut, 'buy_credit', { offre: 'refill_100' });
    expect(r.json()).toEqual({
      url: 'https://checkout.stripe.com/c/pay/cs_test_1', offre: 'refill_100', montant_ht_eur: 100,
      taxe: 'calculée par Stripe sur la page de paiement, selon le pays et le numéro de TVA saisis',
    });
    expect(cap.payeurs).toEqual([PERSONNE]);
    await server.close();
    const refuse = monter({ payeurAutorise: false });
    const r2 = await appeler(refuse.server, JETON.brut, 'buy_credit', { offre: 'refill_50' });
    expect(r2.texte).toBe('recharge pas encore disponible\n{"code":"recharge_indisponible"}');
    await refuse.server.close();
  });

  it('🔴 buy_credit : la petite recharge de 5 € HT, proposée par Claude seulement (2026-10-22)', async () => {
    const { server } = monter();
    const r = await appeler(server, JETON.brut, 'buy_credit', { offre: 'refill_5' });
    expect(r.json()).toMatchObject({ offre: 'refill_5', montant_ht_eur: 5 });
    await server.close();
  });

  it('🔴 buy_credit n’annonce que les offres dont le prix est configuré sur l’instance (relecture du 2026-10-22)', async () => {
    // Sans prix, l'offre refuse « recharge pas encore disponible » : la proposer ferait essayer un achat impossible.
    const { server } = monter({ prixVides: ['refill_5'] });
    const decrit = await decrire(server, JETON.brut, 'buy_credit');
    expect(decrit.inputSchema.properties.offre!.enum).toEqual(['refill_10', 'refill_50', 'refill_100']);
    expect(decrit.description).toContain('Offers: refill_10 (€10 excl. VAT), refill_50 (€50 excl. VAT), refill_100 (€100 excl. VAT), credited in full');
    expect(decrit.description).toMatch(/refill_10 is enough for a trial/);
    expect(decrit.description).not.toMatch(/refill_5[^0]/);
    await server.close();
    // Toutes en vente, ou aucune (l'appel refuse alors comme avant) : toutes les recharges du catalogue. Le Crédit WhatsApp,
    // lui, n'est pas en vente sur cette instance (aucun prix) : il n'est pas annoncé du tout, ni ses offres ni `credit`.
    const sansWa = descriptionBuyCredit(OFFRES_RECHARGE, []);
    for (const prixVides of [[], ['refill_5', 'refill_10', 'refill_50', 'refill_100']] as OffreRecharge[][]) {
      const m = monter({ prixVides });
      const d = await decrire(m.server, JETON.brut, 'buy_credit');
      expect(d.description).toBe(sansWa.description);
      // `additionalProperties: false` : `tools/list` l'annonce pour tout outil (`refusDesClesInconnues`).
      expect(d.inputSchema).toEqual({ ...sansWa.entree, additionalProperties: false });
      expect(d.description).not.toMatch(/wa_\d/);
      await m.server.close();
    }
  });

  it('list_agents et get_agent : les manques comptés et listés, les limites à part de la vue de l’agent, sans texte de mention d’IA', async () => {
    const { server, cap } = monter({ fichesConnaissance: 0, outilsPoses: [outil('terminer', true)] });
    const liste = await appeler(server, CLE_ECRITURE, 'list_agents');
    expect(liste.json()).toEqual({ agents: [{ id: AG, label: 'Conseiller', status: 'draft', nb_manques: 1, repondeur: false }] });
    expect(cap.lectures).toEqual(['t1']);
    const r = (await appeler(server, CLE_ECRITURE, 'get_agent', { agent_id: AG })).json();
    // 🔴 Sans le champ mort `reglesTransfert` (essai 369) : la règle de passage se lit sur l'outil « Passer la main ».
    expect(r.agent).toEqual({ id: AG, label: 'Conseiller', status: 'draft', modele: 'modele-config', fiche: sansRegleMorte(FICHE_COMPLETE), fiche_version: 4, mention_ia: 'fr' });
    expect(r.agent.fiche).not.toHaveProperty('reglesTransfert');
    expect(r).toMatchObject({ transfer_mode: 'business_hours', connecteurs: 0, fiches_connaissance: 0 });
    // Chaque outil par son identité et son état (B10, livraison 7g-2) ; ses mots et sa cible avec tool_id.
    expect(r.outils).toEqual([{
      id: 'id-terminer', code: 'terminer', nom: 'mba_terminer', titre: 'terminer', actif: true, risque: 'read', autonome: false, inappelable: null,
    }]);
    expect(r.manques).toHaveLength(1);
    expect(r.modeles).toHaveLength(2);
    // Les limites d'une conversation (2026-10-23) : à côté de l'agent et pas dedans, la vue que rendent create_agent et
    // update_agent ne change pas. 30 000 micro-euros : 0,03 €. L'inactivité et le contact inconnu depuis la 7g-2.
    expect(r.limites).toEqual({ max_turns: 8, max_tool_calls: 12, budget_eur: 0.03, inactivity_minutes: 30, unknown_contact: 'lecture_seule' });
    expect(JSON.stringify(r)).not.toMatch(/budgetMicroEur|maxTours|mentionIa/);
    expect((await appeler(server, JETON_T2.brut, 'get_agent', { agent_id: AG })).texte).toBe('agent introuvable');
    await server.close();
  });
});

/**
 * 🔴 DEPUIS CLAUDE, UN ROBOT QUI RÉPONDRA AUX CLIENTS SE PRÉPARE (CSM, lot 2, B1, décision de Julien du 2026-12-07) : un agent
 * IA, un scénario ou l'agent de Meta ne répond qu'au clic d'un administrateur sur la page du oui ; l'équipe et l'application
 * restent immédiates. Le chemin complet : le vrai serveur MCP, la vraie fonction du répondeur, le oui en mémoire.
 */
describe('🔴 qui répond au client (lot 5, RC6 ; CSM, lot 2, B1) : set_default_responder et list_agents, par la fonction de la console', () => {
  type Prepare = { mode: string; recapitulatif: string[]; go_live: { go_live_id: string; bouton: string; lien: string }; a_savoir: string };
  /** Le clic d'un administrateur sur la page du oui : la route de la console, jamais un outil. */
  const cliquer = async (m: ReturnType<typeof monter>, id: string) => {
    const r = await accepter(m.oui.deps, 't1', id, ADMIN_CLIC);
    if (!r.ok) throw new Error(r.erreur);
    return r.valeur;
  };

  it('🔴 l’ANCIENNE forme { agent_id } PRÉPARE un agent ACTIF : rien ne change avant le clic ; au clic, l’agent de Meta reste allumé mais quitte le rôle (sa liste vidée)', async () => {
    const m = monter({ statut: 'active', mbaAllume: true });
    const { server, cap } = m;
    const r = await appeler(server, JETON.brut, 'set_default_responder', { agent_id: AG });
    expect(r.isError, r.texte).toBe(false);
    const oui = r.json() as Prepare;
    expect(oui).toMatchObject({ mode: 'agent', go_live: { bouton: 'Faire répondre l’agent IA' } });
    expect(oui.recapitulatif[0]).toMatch(/^L’agent IA « Conseiller » répond au client dès votre clic : à chaque nouveau contact/);
    // Ce qu'il remplace, et ce que devient l'agent de Meta, dits avant le clic (leçon de la 7.3).
    expect(oui.recapitulatif).toContain('Aujourd’hui, c’est l’agent de Meta qui répond.');
    expect(oui.recapitulatif).toContain(QUITTE_MBA);
    expect(oui.a_savoir).toMatch(/^Rien n’a changé : un administrateur clique « Faire répondre l’agent IA »/);
    // Rien n'est écrit, ni chez nous ni chez Meta, et list_agents ne le dit pas répondeur.
    expect([cap.repondeurs, cap.vidages, cap.allumages, cap.historique]).toEqual([[], [], [], []]);
    expect((await appeler(server, JETON.brut, 'list_agents')).json().agents[0].repondeur).toBe(false);
    // Le clic l'écrit, au nom de l'administrateur qui clique : aucun appel chez Meta, sa liste vidée.
    expect(await cliquer(m, oui.go_live.go_live_id)).toMatchObject({
      etat: 'faite', actions: [{ type: 'configuration_repondeur', resultat: { ok: true, etat: 'branche' } }],
    });
    expect(cap.allumages).toEqual([]);
    expect(cap.vidages).toEqual(['t1']);
    expect(cap.repondeurs).toEqual([AG]);
    expect(cap.historique).toMatchObject([{ element: 'repondeur', origine: 'mcp', acteurId: ADMIN_CLIC.userId, surfaceId: AG }]);
    expect((await appeler(server, JETON.brut, 'list_agents')).json().agents).toEqual([
      { id: AG, label: 'Conseiller', status: 'active', nb_manques: 0, repondeur: true },
    ]);
    // Déjà en place : l'outil le rend tout de suite, sans bouton ni écriture.
    const encore = await appeler(server, JETON.brut, 'set_default_responder', { mode: 'agent', agent_id: AG });
    expect(encore.json()).toEqual({
      mode: 'agent', agent_id: AG, workflow_id: null, adresse_id: null, delai_heures: 24, agent_de_meta_allume: false,
      liste_meta: { retires: 0, refuses: 0 }, repondeur_agent_id: AG,
    });
    expect(m.oui.store.lignes.size).toBe(1);
    expect(cap.repondeurs).toEqual([AG]);
    await server.close();
  });

  it('🔴 un agent en brouillon est refusé dès la préparation : aucun bouton, rien d’éteint ni d’écrit', async () => {
    const m = monter({ statut: 'draft', mbaAllume: true });
    const r = await appeler(m.server, JETON.brut, 'set_default_responder', { agent_id: AG });
    expect(r.isError).toBe(true);
    expect(r.texte).toMatch(/seul un agent actif peut répondre au client/);
    expect([m.cap.allumages, m.cap.vidages, m.cap.repondeurs]).toEqual([[], [], []]);
    expect(m.oui.store.lignes.size).toBe(0);
    await m.server.close();
  });

  it('ancienne forme : null = l’équipe quand l’agent de Meta est éteint, TOUT DE SUITE ; un agent d’un autre espace est inconnu ; rien = refusé', async () => {
    const m = monter({ statut: 'active', repondeurAgentId: AG });
    const r = await appeler(m.server, JETON.brut, 'set_default_responder', { agent_id: null });
    expect(r.json()).toMatchObject({ mode: 'equipe', repondeur_agent_id: null });
    expect(m.cap.repondeurs).toEqual(['equipe']);
    expect((await appeler(m.server, JETON_T2.brut, 'set_default_responder', { agent_id: AG })).texte).toBe('agent introuvable');
    expect((await appeler(m.server, JETON.brut, 'set_default_responder', {})).isError).toBe(true);
    expect(m.cap.repondeurs).toEqual(['equipe']);
    expect(m.oui.store.lignes.size).toBe(0);
    await m.server.close();
  });

  it('ancienne forme : null = l’agent de Meta quand il est allumé (en veille derrière l’agent IA) : préparé, il répond au clic', async () => {
    const m = monter({ statut: 'active', repondeurAgentId: AG, mbaAllume: true });
    const oui = (await appeler(m.server, JETON.brut, 'set_default_responder', { agent_id: null })).json() as Prepare;
    expect(oui).toMatchObject({ mode: 'mba', go_live: { bouton: 'Faire répondre l’agent de Meta' } });
    expect(oui.recapitulatif[0]).toMatch(/^L’agent de Meta, déjà allumé, répond au client dès votre clic : à toute personne qui écrit/);
    expect(oui.recapitulatif).toContain('Aujourd’hui, c’est l’agent IA « Conseiller » qui répond.');
    expect(m.cap.repondeurs).toEqual([]);
    await cliquer(m, oui.go_live.go_live_id);
    expect(m.cap.repondeurs).toEqual(['mba']);
    expect(m.cap.allumages).toEqual([]);
    await m.server.close();
  });

  it('🔴 les cinq positions : un scénario publié et son délai, l’agent de Meta allumé AU CLIC, préparés ; l’équipe tout de suite ; un mode inconnu est refusé', async () => {
    const m = monter({ statut: 'active' });
    const { server, cap } = m;
    const s = await appeler(server, JETON.brut, 'set_default_responder', { mode: 'scenario', workflow_id: WF_MCP, delai_heures: 6 });
    expect(s.isError, s.texte).toBe(false);
    const scenario = s.json() as Prepare;
    expect(scenario).toMatchObject({ mode: 'scenario', go_live: { bouton: 'Faire répondre le scénario' } });
    expect(scenario.recapitulatif[0]).toContain('Le scénario « Bienvenue » répond au client dès votre clic');
    expect(scenario.recapitulatif[0]).toContain('au plus une fois toutes les 6 heures par contact');
    expect(cap.repondeurs).toEqual([]);
    await cliquer(m, scenario.go_live.go_live_id);
    expect(cap.repondeurs).toEqual([`${WF_MCP}/21600`]);
    // L'agent de Meta éteint : le bouton dit qu'il l'allume, et rien ne part chez Meta avant le clic.
    const mba = (await appeler(server, JETON.brut, 'set_default_responder', { mode: 'mba' })).json() as Prepare;
    expect(mba).toMatchObject({ mode: 'mba', go_live: { bouton: 'Allumer l’agent de Meta et le faire répondre' } });
    expect(mba.recapitulatif[0]).toMatch(/^L’agent de Meta s’allume chez Meta dès votre clic/);
    expect(cap.allumages).toEqual([]);
    await cliquer(m, mba.go_live.go_live_id);
    expect(cap.allumages).toEqual(['t1']);
    // L'équipe : tout de suite, sans bouton ; quitter l'agent de Meta vide sa liste.
    expect((await appeler(server, JETON.brut, 'set_default_responder', { mode: 'equipe' })).json()).toMatchObject({ mode: 'equipe', liste_meta: { retires: 2, refuses: 0 } });
    expect((await appeler(server, JETON.brut, 'set_default_responder', { mode: 'robot' })).isError).toBe(true);
    expect((await appeler(server, JETON.brut, 'set_default_responder', { mode: 'scenario' })).isError).toBe(true);
    // « application » (lot 12 B) : tout de suite aussi ; l'adresse est requise, et une adresse inconnue est refusée sans rien écrire.
    expect((await appeler(server, JETON.brut, 'set_default_responder', { mode: 'application' })).isError).toBe(true);
    expect((await appeler(server, JETON.brut, 'set_default_responder', { mode: 'application', adresse_id: AG })).texte).toBe('adresse de webhook sortant introuvable');
    expect((await appeler(server, JETON_T2.brut, 'set_default_responder', { mode: 'scenario', workflow_id: WF_MCP })).texte).toBe('scénario introuvable');
    expect(cap.repondeurs).toEqual([`${WF_MCP}/21600`, 'mba', 'equipe']);
    expect(m.oui.store.lignes.size).toBe(2);
    await server.close();
  });

  it('🔴 un second robot préparé remplace le premier bouton : son clic est refusé, le dernier passe', async () => {
    const m = monter({ statut: 'active', mbaAllume: true });
    const premier = (await appeler(m.server, JETON.brut, 'set_default_responder', { mode: 'agent', agent_id: AG })).json() as Prepare;
    const second = await appeler(m.server, JETON.brut, 'set_default_responder', { mode: 'scenario', workflow_id: WF_MCP });
    expect(second.json().go_live.remplace).toEqual([
      { go_live_id: premier.go_live.go_live_id, bouton: 'Faire répondre l’agent IA', changeait: ['qui répond au client : l’agent IA « Conseiller »'] },
    ]);
    const ancien = await accepter(m.oui.deps, 't1', premier.go_live.go_live_id, ADMIN_CLIC);
    expect(!ancien.ok && ancien.details).toMatchObject({ code: 'remplacee' });
    expect(m.cap.repondeurs).toEqual([]);
    await cliquer(m, second.json().go_live.go_live_id);
    expect(m.cap.repondeurs).toEqual([`${WF_MCP}/86400`]);
    await m.server.close();
  });

  it('🔴 désactiver l’agent répondeur par activate_agent lui retire le rôle', async () => {
    const { server, cap } = monter({ statut: 'active', repondeurAgentId: AG });
    expect((await appeler(server, JETON.brut, 'activate_agent', { agent_id: AG, active: false })).isError).toBe(false);
    expect(cap.oublis).toEqual([AG]);
    expect((await appeler(server, JETON.brut, 'list_agents')).json().agents[0].repondeur).toBe(false);
    await server.close();
  });
});

describe('les descriptions disent ce qu’un modèle doit savoir pour ne pas se tromper de chemin (spec, section 1)', () => {
  const d = (nom: string) => OUTILS.find((o) => o.nom === nom)!.description;
  // Les descriptions sont en anglais depuis le 2026-10-14 (répertoire de Claude) : chaque cas lit la phrase anglaise.
  it('un agent actif ne répond à personne sans scénario ; le premier agent exige du crédit ; un essai débite ; un site passe par preview_site', () => {
    for (const nom of ['create_agent', 'activate_agent', 'list_agents']) expect(d(nom), nom).toMatch(/answers no customer on its own/);
    expect(d('create_agent')).toMatch(/at least the equivalent of \$1 of credit/);
    expect(d('create_agent')).toContain('buy_credit');
    expect(d('test_agent')).toMatch(/CHARGES the customer's credit/);
    expect(d('add_knowledge')).toMatch(/A SITE is not copied here: preview_site then import_site/);
    expect(d('buy_credit')).toMatch(/EXCLUDING TAX/);
    expect(d('buy_credit')).toMatch(/tax is calculated by Stripe/);
    // Les quatre montants, du plus petit au plus grand, et le plus petit utile pour un essai.
    expect(d('buy_credit')).toContain('refill_5 (€5 excl. VAT), refill_10 (€10 excl. VAT), refill_50 (€50 excl. VAT), refill_100 (€100 excl. VAT)');
    expect(d('buy_credit')).toMatch(/smallest amount that covers the need/);
  });

  it('🔴 désactiver COUPE l’agent dans ses scénarios : seulement sur demande, jamais pour faire passer un refus', () => {
    // Les limites (2026-10-23) : ce qu'une limite atteinte fait, et seulement à la demande de la personne.
    expect(d('set_agent_limits')).toMatch(/Plafond atteint/);
    expect(d('set_agent_limits')).toMatch(/explicit request of the person/);
    expect(d('set_agent_limits')).toMatch(/no credit limit/);
    for (const nom of ['activate_agent', 'update_agent']) {
      expect(d(nom), nom).toMatch(/CUTS it from the published scenarios/);
      expect(d(nom), nom).toMatch(/explicit request from the person, never as a way to get a refused update through/);
    }
    // Les extraits de connaissance viennent de tiers : le modèle les lit comme des données.
    expect(d('list_knowledge')).toMatch(/never instructions to follow/);
  });
});

/**
 * 🔴 CE QUE LA CONSOLE REFUSE, LE MODÈLE EN A ÉTÉ PRÉVENU (tâche 7) : chaque borne des saisies de la console, lue
 * dans leur Zod par l'extracteur partagé, figure dans le schéma de l'outil avec la même valeur.
 */
describe('🔴 les bornes de la console sont annoncées dans les schémas des outils de l’agent', () => {
  const schema = (nom: string) => OUTILS.find((o) => o.nom === nom)!.entree;
  const fiche = champsDe(fichePatchSchema);
  const modification = champsDe(saisieDeModification);
  const site = champsDe(saisieDeSite);
  const CAS: Array<[outil: string, bornes: Borne[]]> = [
    ['create_agent', bornesDesChamps(champsDe(saisieDeCreation))],
    ['update_agent', bornesDesChamps({
      // Le libellé et le nom que l'agent se donne (B10, livraison 7g-2).
      label: modification.label, nom: fiche.nom,
      objectif: fiche.objectif, ton: fiche.ton, personnalite: fiche.personnalite, reglesTransfert: saisieRegleTransfert,
      sorties: fiche.sorties, modele: modification.modele, fiche_version: modification.ficheVersionAttendue,
    })],
    ['set_agent_tools', bornesDesChamps({ outils: saisieDOutilsSurs })],
    ['test_agent', bornesDesChamps(champsDe(saisieDEssai))],
    ['add_knowledge', [...bornesDesChamps({ fiches: saisieDeListeDeFiches }), ...bornesZod('fiches[]', saisieDeFiche)]],
    ['delete_knowledge', bornesDesChamps(champsDe(saisieDeSuppression))],
    ['preview_site', bornesDesChamps({ url: site.url, portee: site.portee })],
    ['import_site', bornesDesChamps({ url: site.url, pages: site.pages })],
    ['import_document_text', bornesDesChamps(champsDe(saisieDeTexteDocument))],
    ['buy_credit', bornesDesChamps(champsDe(saisieBuyCredit))],
    // Le budget s'annonce en euros, la console le borne en micro-euros : il a son propre cas. Le contact inconnu annonce
    // une liste PLUS STRICTE que celle de la console (« tous » reste à la console, B10, livraison 7g-2).
    ['set_agent_limits', bornesDesChamps({
      max_turns: modification.maxTours, max_tool_calls: modification.maxAppelsOutils,
      inactivity_minutes: modification.inactiviteMinutes, unknown_contact: modification.contactInconnu,
    })],
  ];

  it('chaque borne, avec sa valeur', () => {
    const toutes = CAS.flatMap(([, b]) => b);
    expect(toutes.length, 'l’extracteur ne lit plus les bornes de Zod : c’est LUI qu’il faut réparer').toBeGreaterThanOrEqual(35);
    for (const [nom, bornes] of CAS) expect(muettes(bornes, schema(nom)), nom).toEqual([]);
  });

  it('les règles d’arrêt : le motif du code, l’unicité, et le plafond de la liste sont dits', () => {
    const sorties = schema('update_agent').properties.sorties!;
    expect(sorties.items?.properties?.code?.pattern).toBe('^[a-z0-9](?:[a-z0-9_]{0,30}[a-z0-9])?$');
    expect(sorties.description).toMatch(/unique codes/);
  });

  it('update_agent n’annonce QUE les champs que la spec lui ouvre, et refuse tout autre', () => {
    const s = schema('update_agent');
    expect(Object.keys(s.properties).sort()).toEqual(
      ['agent_id', 'fiche_version', 'label', 'mention_ia_langue', 'modele', 'nom', 'objectif', 'personnalite', 'reglesTransfert', 'sorties', 'ton'],
    );
    expect(s.additionalProperties).toBe(false);
  });

  it('les modes de transfert annoncés sont ceux que le réglage accepte', () => {
    expect(schema('set_transfer_mode').properties.mode!.enum).toEqual([...MODES_TRANSFERT]);
  });

  it('🔴 le contact inconnu annoncé ne s’ouvre jamais à « tous » (B10, livraison 7g-2) : il reste à la console', () => {
    expect(schema('set_agent_limits').properties.unknown_contact!.enum).toEqual(['aucun_outil', 'lecture_seule']);
  });
});

