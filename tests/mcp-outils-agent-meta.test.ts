import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CompteChez360dialog } from '../src/meta/credentials';
import { ECRITURES_PAR_IMPORT } from '../src/mcp/outils-agent-meta';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { RefusOutil } from '../src/mcp/saisie';
import { MetaApiError } from '../src/meta/errors';
import type { AgentSettings, BudgetAgent, BusinessInfo, Faq, InsightConversations, InsightEvenement, InsightOutil, MbaClient, Skill } from '../src/mba/client';
import { ETAT_META_ILLISIBLE, META_A_REFUSE, SANS_ENTREPRISE, activationPour, type MbaRouteDeps } from '../src/http/mba';
import type { ModeRepondeur } from '../src/repondeur/mode';
import type { DepsReglageRepondeur } from '../src/repondeur/reglage';
import { DROITS } from '../src/offres/offres';
import { accepter } from '../src/mise-en-ligne/mise-en-ligne';
import { ADMIN, monter as monterOui } from './mise-en-ligne-fixtures';
import type { EssaiMba, EssaiMbaAEcrire } from '../src/mba/essais';
import type { KnowledgeFile, Website } from '../src/mba/client';
import type { CreationMessageInteractif, MessageInteractif, ModificationMessageInteractif } from '../src/mba/messages-interactifs';

/**
 * L'AGENT DE META DEPUIS CLAUDE (lot 7 du CSM, livraison 7.1, plan `docs/superpowers/plans/2026-12-04-csm-lot7-agent-meta.md`) :
 * les mêmes gestes que ses onglets de la console, sur le numéro de l'espace résolu côté serveur, au nom de la personne,
 * avec l'historique des suppressions. La fonction d'offre (refus en Pro, avec le lien de l'offre) est celle de chaque
 * outil, tenue par `FONCTION_DES_OUTILS` (`tests/mcp-serveur.test.ts`) et par la parité du lot 7.
 */

const T = 't-meta';
const PN = 'pn-de-l-espace';
const MOI = '7777bbbb-7777-4777-8777-77777777bbbb';
const PERSONNE = { userId: MOI, autorisationId: 'aut-1' };
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;

/** Le client de Meta d'un espace, en mémoire : chaque écriture est notée, la prochaine peut être refusée. */
class FauxMeta {
  readonly appels: string[] = [];
  eligible = true;
  settings: AgentSettings | null = {
    agent_id: 'ag-1', rollout: { enabled: true }, ai_audience: 'ALLOWLISTED_ONLY', followup: { enabled: false },
    never_say_phrases: ['promo'],
  };
  bi: BusinessInfo = { business_description: 'Vente de vélos', contact_info: { email: 'contact@velos.fr', address: '1 rue des Cycles' } };
  faqs: Faq[] = [{ id: 'f1', question: 'Quels sont vos horaires ?', answer: 'De 9 h à 18 h.' }];
  skills: Skill[] = [{ id: 's1', title: 'retours', description: 'Quand le client parle de retour', skill: 'Trente jours.', status: 'active' }];
  /** Levée par la prochaine écriture, puis oubliée. */
  refus: Error | null = null;

  private ecrire(geste: string): void {
    this.appels.push(geste);
    if (this.refus) {
      const e = this.refus;
      this.refus = null;
      throw e;
    }
  }

  /** Levée par chaque lecture de l'éligibilité tant qu'elle est posée : la question n'a pas pu être posée. */
  illisible: Error | null = null;
  async isEligible(pn: string): Promise<boolean> {
    this.appels.push(`isEligible ${pn}`);
    if (this.illisible) throw this.illisible;
    return this.eligible;
  }
  async getSettings(pn: string): Promise<AgentSettings | null> { this.appels.push(`getSettings ${pn}`); return structuredClone(this.settings); }
  async getBusinessInfo(pn: string): Promise<BusinessInfo> { this.appels.push(`getBusinessInfo ${pn}`); return structuredClone(this.bi); }
  async putBusinessInfo(pn: string, info: BusinessInfo): Promise<BusinessInfo> {
    this.ecrire(`putBusinessInfo ${pn} ${JSON.stringify(info)}`);
    this.bi = structuredClone(info);
    return info;
  }
  async listFaqs(pn: string): Promise<Faq[]> { this.appels.push(`listFaqs ${pn}`); return structuredClone(this.faqs); }
  async createFaq(pn: string, faq: Faq): Promise<{ id: string }> {
    this.ecrire(`createFaq ${pn} ${faq.question}`);
    const id = `f${this.faqs.length + 1}`;
    this.faqs.push({ id, ...faq });
    return { id };
  }
  async updateFaq(pn: string, id: string, faq: Faq): Promise<{ success: true }> {
    this.ecrire(`updateFaq ${pn} ${id} ${faq.question} / ${faq.answer}`);
    this.faqs = this.faqs.map((f) => (f.id === id ? { id, ...faq } : f));
    return { success: true };
  }
  async deleteFaq(pn: string, id: string): Promise<void> {
    this.ecrire(`deleteFaq ${pn} ${id}`);
    this.faqs = this.faqs.filter((f) => f.id !== id);
  }
  async listSkills(pn: string, agentId: string): Promise<Skill[]> { this.appels.push(`listSkills ${pn} ${agentId}`); return structuredClone(this.skills); }
  async createSkill(pn: string, agentId: string, skill: Skill): Promise<{ id: string }> {
    this.ecrire(`createSkill ${pn} ${agentId} ${skill.title} | ${skill.description} | ${skill.skill}`);
    this.skills.push({ id: 's2', ...skill, status: 'pending_review' });
    return { id: 's2' };
  }
  async updateSkill(pn: string, id: string, skill: Skill): Promise<{ success: true }> {
    this.ecrire(`updateSkill ${pn} ${id} ${skill.title}`);
    return { success: true };
  }
  async deleteSkill(pn: string, id: string): Promise<void> {
    this.ecrire(`deleteSkill ${pn} ${id}`);
    this.skills = this.skills.filter((s) => s.id !== id);
  }
  /** Le 2026-12-01 à minuit UTC, en secondes Unix, comme Meta date les messages interactifs. */
  messages: MessageInteractif[] = [{
    id: 'm1', titre: 'boutons-rdv', type: 'interactive_reply_buttons', actif: true,
    consigne: 'Quand : le client veut un rendez-vous\nTrois boutons : matin, midi, soir.', formulaireId: null, creeLe: 1796083200, modifieLe: 1796083200,
  }];
  websites: Website[] = [];
  files: KnowledgeFile[] = [{ id: 'd0', file_name: 'ancien.pdf', status: 'ready' }];
  async listMessagesInteractifs(pn: string): Promise<MessageInteractif[]> { this.appels.push(`listMessagesInteractifs ${pn}`); return structuredClone(this.messages); }
  async creerMessageInteractif(pn: string, c: CreationMessageInteractif): Promise<MessageInteractif> {
    this.ecrire(`creerMessageInteractif ${pn} ${c.titre} ${c.type} ${c.formulaireId ?? '-'}`);
    const m: MessageInteractif = { id: `m${this.messages.length + 1}`, titre: c.titre, type: c.type, actif: true, consigne: c.consigne, formulaireId: c.formulaireId, creeLe: 1796083200, modifieLe: 1796083200 };
    this.messages.push(m);
    return structuredClone(m);
  }
  async modifierMessageInteractif(pn: string, id: string, v: ModificationMessageInteractif): Promise<MessageInteractif> {
    this.ecrire(`modifierMessageInteractif ${pn} ${id} ${JSON.stringify(v)}`);
    const m = this.messages.find((x) => x.id === id)!;
    Object.assign(m, v.titre === undefined ? {} : { titre: v.titre }, v.consigne === undefined ? {} : { consigne: v.consigne }, v.actif === undefined ? {} : { actif: v.actif });
    return structuredClone(m);
  }
  async supprimerMessageInteractif(pn: string, id: string): Promise<void> {
    this.ecrire(`supprimerMessageInteractif ${pn} ${id}`);
    this.messages = this.messages.filter((x) => x.id !== id);
  }
  async listWebsites(pn: string): Promise<Website[]> { this.appels.push(`listWebsites ${pn}`); return structuredClone(this.websites); }
  async createWebsite(pn: string, url: string): Promise<Website> {
    this.ecrire(`createWebsite ${pn} ${url}`);
    const w: Website = { id: `w${this.websites.length + 1}`, url, crawl_status: 'pending' };
    this.websites.push(w);
    return structuredClone(w);
  }
  async deleteWebsite(pn: string, id: string): Promise<void> {
    this.ecrire(`deleteWebsite ${pn} ${id}`);
    this.websites = this.websites.filter((x) => x.id !== id);
  }
  async listFiles(pn: string): Promise<KnowledgeFile[]> { this.appels.push(`listFiles ${pn}`); return structuredClone(this.files); }
  async uploadFile(pn: string, nom: string, contenu: Blob): Promise<KnowledgeFile> {
    this.ecrire(`uploadFile ${pn} ${nom} ${contenu.type} ${contenu.size}`);
    const d: KnowledgeFile = { id: 'd1', file_name: nom, status: 'processing' };
    this.files.push(d);
    return structuredClone(d);
  }
  async deleteFile(pn: string, id: string): Promise<void> {
    this.ecrire(`deleteFile ${pn} ${id}`);
    this.files = this.files.filter((x) => x.id !== id);
  }
  async test(pn: string, message: string, conversationId?: string): Promise<Record<string, unknown>> {
    this.ecrire(`test ${pn} ${message} ${conversationId ?? '-'}`);
    return { agent_response: 'Nous ouvrons à 9 h.', conversation_id: conversationId ?? 'conv-1', quick_replies: ['Merci'] };
  }
  // Livraison 7.3 : les réglages, réécrits en entier comme le PUT de Meta ; le plafond, tenu par le Business Manager ; le tableau.
  async putSettings(pn: string, s: AgentSettings, agentId?: string): Promise<{ success: true }> {
    this.ecrire(`putSettings ${pn} ${agentId ?? '-'}`);
    this.settings = structuredClone(s);
    return { success: true };
  }
  budgets: BudgetAgent[] = [];
  /** Levée par chaque lecture des plafonds tant qu'elle est posée. */
  refusBudgets: Error | null = null;
  async lireBudgets(bm: string): Promise<BudgetAgent[]> {
    this.appels.push(`lireBudgets ${bm}`);
    if (this.refusBudgets) throw this.refusBudgets;
    return structuredClone(this.budgets);
  }
  async ecrireBudgets(bm: string, budgets: readonly BudgetAgent[]): Promise<void> {
    this.ecrire(`ecrireBudgets ${bm} ${JSON.stringify(budgets)}`);
    this.budgets = structuredClone([...budgets]);
  }
  /** Ce que rend chaque lecture du tableau ; une erreur la fait échouer. */
  tableau: { conversations: InsightConversations | Error; outils: InsightOutil[] | Error; evenements: InsightEvenement[] | Error } = {
    conversations: { traitees: 12, enAttenteEquipe: 3 },
    outils: [{ nom: 'EngageMe › add_tag', brut: 'ag-1_EngageMe__add_tag', conversations: 4, latenceMs: 850, succes: 0.75, erreurs: 0.25, timeouts: 0 }],
    evenements: [{ type: 'order_shipped', recus: 9, traites: 8, latenceMs: 1200 }],
  };
  private lu<V>(geste: string, v: V | Error): V {
    this.appels.push(geste);
    if (v instanceof Error) throw v;
    return structuredClone(v);
  }
  async insightsConversations(pn: string, debut: string, fin: string): Promise<InsightConversations> { return this.lu(`insightsConversations ${pn} ${debut} ${fin}`, this.tableau.conversations); }
  async insightsOutils(pn: string, debut: string, fin: string): Promise<InsightOutil[]> { return this.lu(`insightsOutils ${pn} ${debut} ${fin}`, this.tableau.outils); }
  async insightsEvenements(pn: string, debut: string, fin: string): Promise<InsightEvenement[]> { return this.lu(`insightsEvenements ${pn} ${debut} ${fin}`, this.tableau.evenements); }
}

interface Banc {
  deps: DepsMcp;
  meta: FauxMeta;
  /** Les adresses téléchargées, le refus du prochain téléchargement, et les places de téléchargement prises. */
  telechargements: string[];
  refusTelechargement: string | null;
  /** Ce que rend le prochain téléchargement, un PDF par défaut. */
  contenu: Buffer;
  placeLibre: boolean;
  places: number;
  /** Le plafond des opérations lourdes : ouvert ou non, et ses consommations. */
  plafondLibre: boolean;
  consommations: number;
  suppressions: Array<Parameters<MbaRouteDeps['journaliserSuppression']>[1]>;
  essais: EssaiMbaAEcrire[];
  clientsOuverts: string[];
  /** Notre drapeau de l'agent de Meta, chaque fois qu'il est écrit ; les messages de passage posés en base ; les comptes WhatsApp lus chez Meta. */
  drapeaux: boolean[];
  choixPassage: unknown[];
  wabasLus: string[];
  /** Le oui de mise en ligne (CSM, lot 2, B1) : son magasin en mémoire, et le répondeur bâti sur le câblage de l'outil. */
  oui: ReturnType<typeof monterOui>;
}

function banc(o: {
  numero?: string | null; messages?: () => Promise<number>; essaisEnPanne?: boolean; messageEnBase?: boolean; dialog360?: boolean;
  /** Le compte WhatsApp de l'espace et son Business Manager chez Meta (7.3) ; le mode de passage de main de l'espace. */
  waba?: string | null; bm?: string | null; modePassage?: 'always' | 'never';
  /** Qui répond au client au départ (« Qui répond au client ») : l'équipe par défaut, comme un espace neuf. */
  repondeur?: 'equipe' | 'mba' | 'agent';
} = {}): Banc {
  const meta = new FauxMeta();
  const suppressions: Banc['suppressions'] = [];
  const essais: EssaiMbaAEcrire[] = [];
  const clientsOuverts: string[] = [];
  const drapeaux: boolean[] = [];
  const choixPassage: unknown[] = [];
  const wabasLus: string[] = [];
  const repondeur: { mode: ModeRepondeur; mbaEnabled: boolean; agentId: string | null } = {
    mode: o.repondeur ?? 'equipe', mbaEnabled: o.repondeur === 'mba', agentId: o.repondeur === 'agent' ? 'agent-ia-1' : null,
  };
  const agentMeta = {
    journaliserSuppression: async (tenant: string, ligne: Banc['suppressions'][number]) => {
      expect(tenant).toBe(T);
      suppressions.push(ligne);
    },
    meta: {
      mbaClientForTenant: async (tenant: string) => {
        if (o.dialog360) throw new CompteChez360dialog('waba-1');
        clientsOuverts.push(tenant);
        return meta as unknown as MbaClient;
      },
      phoneClientForTenant: async (tenant: string) => {
        expect(tenant).toBe(T);
        return {
          getWabaHealth: async (waba: string) => {
            wabasLus.push(waba);
            return o.bm === null ? {} : { ownerBusinessId: o.bm ?? 'bm-1', ownerBusinessName: 'Vélos SAS' };
          },
        };
      },
    },
    repo: {
      getTenantPhoneNumberId: async (tenant: string) => (tenant === T ? (o.numero === undefined ? PN : o.numero) : null),
      getTenantWabaId: async (tenant: string) => (tenant === T ? (o.waba === undefined ? 'waba-1' : o.waba) : null),
      phoneNumberBelongsToTenant: async () => { throw new Error('les outils résolvent le numéro, ils ne le reçoivent pas'); },
    },
    reglages: {
      // 🔴 La règle de `PgTenantSettingsStore.setMbaEnabled`, dans la même écriture que le drapeau : allumer quand personne ne
      // répond (l'équipe, ou une cible disparue) passe en mode `mba`, éteindre en mode `mba` rend la main à l'équipe.
      setMbaEnabled: async (tenant: string, enabled: boolean) => {
        expect(tenant).toBe(T);
        drapeaux.push(enabled);
        if (enabled && (repondeur.mode === 'equipe' || (repondeur.mode === 'agent' && repondeur.agentId === null))) repondeur.mode = 'mba';
        else if (!enabled && repondeur.mode === 'mba') repondeur.mode = 'equipe';
        repondeur.mbaEnabled = enabled;
      },
      get: async () => ({
        mbaEnabled: repondeur.mbaEnabled, repondeurMode: repondeur.mode, repondeurAgentId: repondeur.agentId, repondeurWorkflowId: null,
        repondeurAdresseId: null, mbaHandoffMode: o.modePassage ?? null,
      }),
      horairesEffectifs: async () => { throw new Error('inutile ici'); },
      lireMessagePassage: async () => (o.messageEnBase ? { message_selection: 'CUSTOM' as const, message: 'Un conseiller vous répond.' } : null),
      poserMessagePassage: async (tenant: string, choix: unknown) => { expect(tenant).toBe(T); choixPassage.push(choix); },
    },
    attendre: async () => {},
    // Le seul formulaire publié de l'espace : 123.
    formulaires: { estPublie: async (tenant: string, flowId: string) => tenant === T && flowId === '123' },
    essais: {
      ecrire: async (tenant: string, pn: string, e: EssaiMbaAEcrire) => {
        expect([tenant, pn]).toEqual([T, PN]);
        if (o.essaisEnPanne) throw new Error('base indisponible');
        essais.push(e);
      },
      lister: async (tenant: string, pn: string, limite: number): Promise<EssaiMba[]> => {
        expect([tenant, pn, limite]).toEqual([T, PN, 20]);
        return [{ id: 'e1', conversationId: 'conv-1', message: 'Bonjour', reponse: null, raisonPassage: 'customer_request', raisonSansReponse: null, createdAt: '2026-12-04T20:00:00.000Z' }];
      },
    },
    stats: { messagesEcritsParMba: o.messages ?? (async () => 42) },
  } satisfies MbaRouteDeps;
  // Le oui de mise en ligne (CSM, lot 2, B1) : le répondeur de la console, bâti sur le MÊME câblage que l'interrupteur de
  // l'outil (`activationPour`), comme `repondeurDeLaConsole` dans `src/index.ts`. La personne prépare, un administrateur clique.
  const oui = monterOui({ offre: 'business' });
  const repondeurDuOui: DepsReglageRepondeur = {
    agents: { complet: async () => null },
    scenarios: { getById: async () => null, listResume: async () => [] },
    reglages: {
      get: async () => ({ ...(await agentMeta.reglages.get()), repondeurDelaiScenarioS: 86400 }),
      setRepondeur: async (tenant, c) => {
        expect(tenant).toBe(T);
        repondeur.mode = c.mode;
        repondeur.agentId = c.mode === 'agent' ? c.agentId : null;
      },
    },
    gatewayDisponible: true,
    activation: activationPour(agentMeta),
    liste: { toutRetirer: async () => ({ retires: 0, refuses: 0 }) },
    historique: { ecrire: async () => {} },
    fils: { reprendreLesFilsDeMeta: async () => 0 },
    offres: { offreDe: async () => ({ offre: 'business', droits: DROITS.business, retourEnBaseLe: null, agence: null }) },
    adresses: { lire: async () => null, lister: async () => [] },
  };
  oui.deps.repondeur = repondeurDuOui;
  oui.store.admins.add(MOI);
  const b: Banc = { deps: {} as DepsMcp, meta, suppressions, essais, clientsOuverts, drapeaux, choixPassage, wabasLus, telechargements: [], refusTelechargement: null, contenu: Buffer.from('%PDF-1.7'), placeLibre: true, places: 0, plafondLibre: true, consommations: 0, oui };
  const medias = {
    telecharger: async (url: string, plafond: number) => {
      expect(plafond).toBe(20 * 1024 * 1024);
      b.telechargements.push(url);
      return b.refusTelechargement === null ? { octets: b.contenu } : { refus: b.refusTelechargement };
    },
    places: { prendre: () => { if (!b.placeLibre) return null; b.places += 1; return () => { b.places -= 1; }; } },
  };
  const couteux = { consommer: async (tenant: string) => { expect(tenant).toBe(T); b.consommations += 1; return { accepte: b.plafondLibre, attenteMs: 1000 }; } };
  b.deps = { agentMeta, medias, couteux, misesEnLigne: oui.deps } as unknown as DepsMcp;
  return b;
}

async function refus(promesse: Promise<unknown>): Promise<RefusOutil> {
  const err = await promesse.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(RefusOutil);
  return err as RefusOutil;
}

describe('le numéro de l’espace, résolu côté serveur', () => {
  it('sans numéro relié, chaque outil refuse en le disant, sans ouvrir de client de Meta', async () => {
    const b = banc({ numero: null });
    for (const nom of ['get_meta_agent', 'list_meta_agent_faq', 'list_meta_agent_tests', 'get_meta_agent_stats']) {
      const r = await refus(outil(nom).executer(b.deps, T, {}, PERSONNE));
      expect(r.code).toBe('conflict');
      expect(r.message).toContain('start_whatsapp_connection');
    }
    const r = await refus(outil('add_meta_agent_faq').executer(b.deps, T, { question: 'Q', answer: 'R' }, PERSONNE));
    expect(r.code).toBe('conflict');
    expect(b.clientsOuverts).toEqual([]);
  });

  it('un numéro relié par 360dialog : la phrase de la console, jamais un échec interne', async () => {
    const b = banc({ dialog360: true });
    const r = await refus(outil('get_meta_agent').executer(b.deps, T, {}, null));
    expect([r.code, r.message]).toEqual(['conflict', 'Cette fonction n’est pas disponible pour un numéro relié par 360dialog.']);
  });

  it('🔴 les suppressions faites par Claude sont signées « mcp » dans le vrai câblage, celles de la console « formulaire »', () => {
    const index = readFileSync(resolve(__dirname, '../src/index.ts'), 'utf8');
    const debut = index.indexOf('const journaliserSuppressionMba');
    expect(debut, 'le journal des suppressions de l’agent de Meta n’est plus là où ce test le cherche').toBeGreaterThan(0);
    const fabrique = index.slice(debut, index.indexOf('const depsMba', debut));
    expect(fabrique).toContain("surface: 'mba'");
    expect(fabrique).toMatch(/\borigine, acteurEmail: null/);
    expect(index).toContain("journaliserSuppression: journaliserSuppressionMba('formulaire'),");
    expect(index).toContain("agentMeta: { ...depsMba, journaliserSuppression: journaliserSuppressionMba('mcp') },");
  });

  it('chaque appel à Meta porte le numéro de l’espace, et le client est celui de l’espace', async () => {
    const b = banc();
    await outil('list_meta_agent_faq').executer(b.deps, T, {}, null);
    await outil('add_meta_agent_faq').executer(b.deps, T, { question: 'Livrez-vous ?', answer: 'Oui, partout.' }, PERSONNE);
    expect(b.clientsOuverts).toEqual([T, T]);
    expect(b.meta.appels).toEqual([`listFaqs ${PN}`, `createFaq ${PN} Livrez-vous ?`]);
  });
});

describe('get_meta_agent', () => {
  it('l’état, les réglages, ce qui reste à faire et les messages écrits', async () => {
    const b = banc();
    const r = await outil('get_meta_agent').executer(b.deps, T, {}, null) as Record<string, unknown>;
    expect(r).toMatchObject({
      phone_number_id: PN, eligible: true, onboarded: true, agent_id: 'ag-1', messages_written: 42, hand_off_mode: 'always',
      settings: { switched_on: true, audience: 'ALLOWLISTED_ONLY', follow_up: false, never_say_phrases: ['promo'], hand_off: null },
    });
    const setup = r.setup as { tasks: Array<{ task: string; state: string }>; required_done: number };
    expect(setup.tasks.find((t) => t.task === 'faq')?.state).toBe('done');
    expect(setup.tasks.find((t) => t.task === 'business_info')?.state).toBe('done');
    expect(setup.tasks.every((t) => ['done', 'to_do', 'unknown'].includes(t.state))).toBe(true);
  });

  it('le message de passage gardé en base quand Meta cache le bloc, comme l’écran ; le mode de passage de l’espace', async () => {
    const b = banc({ messageEnBase: true, modePassage: 'never' });
    expect(await outil('get_meta_agent').executer(b.deps, T, {}, null)).toMatchObject({ hand_off_mode: 'never' });
    const r = await outil('get_meta_agent').executer(b.deps, T, {}, null) as { settings: { hand_off: unknown } };
    expect(r.settings.hand_off).toEqual({ enabled: null, message_selection: 'CUSTOM', message: 'Un conseiller vous répond.' });
  });

  it('un compte de messages illisible vaut null, jamais 0 ; un numéro pas encore ouvert par Meta n’a pas de réglages', async () => {
    const b = banc({ messages: async () => { throw new Error('base'); } });
    b.meta.eligible = false;
    const r = await outil('get_meta_agent').executer(b.deps, T, {}, null) as Record<string, unknown>;
    expect(r).toMatchObject({ eligible: false, onboarded: false, agent_id: null, settings: null, setup: null, messages_written: null });
    expect(b.meta.appels).not.toContain(`listFaqs ${PN}`);
  });
});

describe('la fiche d’activité', () => {
  it('se lit telle que Meta la rend, les champs absents à null', async () => {
    const b = banc();
    expect(await outil('get_meta_agent_business_info').executer(b.deps, T, {}, null)).toEqual({
      business_description: 'Vente de vélos', payment_method: null, return_policy: null, purchase_info: null,
      delivery_and_shipping: null, contact_info: { email: 'contact@velos.fr', address: '1 rue des Cycles' },
    });
  });

  it('ne change que les champs donnés, vide un champ sur un texte vide, et fusionne le contact', async () => {
    const b = banc();
    await outil('update_meta_agent_business_info').executer(b.deps, T, {
      return_policy: 'Trente jours.', business_description: '', contact_info: { hours_of_operation: '9 h - 18 h' },
    }, PERSONNE);
    expect(b.meta.bi).toEqual({
      business_description: '', return_policy: 'Trente jours.',
      contact_info: { email: 'contact@velos.fr', address: '1 rue des Cycles', hours_of_operation: '9 h - 18 h' },
    });
    // Une modification ne se journalise pas, comme depuis le formulaire : seules les suppressions.
    expect(b.suppressions).toEqual([]);
  });

  it('refuse sans personne, sans rien à changer, ou au-delà de la borne annoncée', async () => {
    const b = banc();
    const u = outil('update_meta_agent_business_info');
    expect((await refus(u.executer(b.deps, T, { return_policy: 'x' }, null))).code).toBe('forbidden');
    expect((await refus(u.executer(b.deps, T, {}, PERSONNE))).message).toContain('rien à changer');
    expect((await refus(u.executer(b.deps, T, { return_policy: 'x'.repeat(5001) }, PERSONNE))).message).toContain('5000');
    expect((await refus(u.executer(b.deps, T, { contact_info: { email: 'x'.repeat(1001) } }, PERSONNE))).message).toContain('contact_info.email');
    expect((await refus(u.executer(b.deps, T, { contact_info: { phone: '0102030405' } }, PERSONNE))).message).toContain('phone inconnu');
    expect((await refus(u.executer(b.deps, T, { contact_info: {} }, PERSONNE))).message).toContain('rien à changer');
    expect(u.entree.properties.return_policy?.maxLength).toBe(5000);
    expect(u.entree.properties.contact_info?.properties?.email?.maxLength).toBe(1000);
    expect(b.meta.appels.filter((a) => a.startsWith('put'))).toEqual([]);
  });
});

describe('la FAQ', () => {
  it('se liste avec son compte et les identifiants de ses entrées', async () => {
    const b = banc();
    expect(await outil('list_meta_agent_faq').executer(b.deps, T, {}, null)).toEqual({
      count: 1, offset: 0, faq: [{ faq_id: 'f1', question: 'Quels sont vos horaires ?', answer: 'De 9 h à 18 h.' }], next_offset: null,
    });
  });

  it('se lit page par page, la borne annoncée ramenée plutôt que refusée', async () => {
    const b = banc();
    b.meta.faqs = Array.from({ length: 5 }, (_, i) => ({ id: `f${i + 1}`, question: `Q${i + 1}`, answer: 'R' }));
    const l = outil('list_meta_agent_faq');
    const p = await l.executer(b.deps, T, { limit: 2, offset: 2 }, null) as { faq: Array<{ faq_id: string }>; next_offset: number | null; count: number };
    expect([p.count, p.faq.map((x) => x.faq_id), p.next_offset]).toEqual([5, ['f3', 'f4'], 4]);
    const fin = await l.executer(b.deps, T, { limit: 1000, offset: 4 }, null) as { faq: unknown[]; next_offset: number | null };
    expect([fin.faq.length, fin.next_offset]).toEqual([1, null]);
    expect(l.entree.properties.limit).toMatchObject({ minimum: 1, maximum: 200 });
  });

  it('une modification exige la question ET la réponse, comme dans la console', async () => {
    const b = banc();
    const r = await refus(outil('update_meta_agent_faq').executer(b.deps, T, { faq_id: 'f1', question: 'Horaires ?' }, PERSONNE));
    expect(r.message).toBe('answer requise');
    await outil('update_meta_agent_faq').executer(b.deps, T, { faq_id: 'f1', question: ' Horaires ? ', answer: ' 9 h - 19 h ' }, PERSONNE);
    expect(b.meta.appels).toContain(`updateFaq ${PN} f1 Horaires ? / 9 h - 19 h`);
  });

  it('🔴 une suppression laisse sa ligne à l’historique, au nom de la personne : chez Meta, elle est définitive', async () => {
    const b = banc();
    expect(await outil('delete_meta_agent_faq').executer(b.deps, T, { faq_id: 'f1' }, PERSONNE)).toEqual({ deleted: 'f1' });
    expect(b.suppressions).toEqual([{
      element: 'faq', cible: 'f1', libelle: 'FAQ : Quels sont vos horaires ?', acteurId: MOI,
      avant: { id: 'f1', question: 'Quels sont vos horaires ?', answer: 'De 9 h à 18 h.' },
    }]);
  });

  it('un refus de Meta devient un refus lisible avec sa phrase ; une panne de Meta reste une panne', async () => {
    const b = banc();
    b.meta.refus = new MetaApiError(400, { message: 'Invalid parameter', type: 'OAuthException', code: 100, error_user_msg: 'La question est trop longue.' });
    const r = await refus(outil('add_meta_agent_faq').executer(b.deps, T, { question: 'Q', answer: 'R' }, PERSONNE));
    expect([r.code, r.message, r.precisions]).toEqual(['invalid_args', 'Meta a refusé : La question est trop longue.', { cause: 'meta_rejected' }]);
    b.meta.refus = new MetaApiError(404, { message: 'Not found', type: 'GraphMethodException', code: 100 });
    expect((await refus(outil('delete_meta_agent_faq').executer(b.deps, T, { faq_id: 'f9' }, PERSONNE))).code).toBe('not_found');
    b.meta.refus = new MetaApiError(429, { message: 'Too many calls', type: 'OAuthException', code: 4 }, 12_000);
    const debit = await refus(outil('add_meta_agent_faq').executer(b.deps, T, { question: 'Q', answer: 'R' }, PERSONNE));
    expect([debit.code, debit.precisions]).toEqual(['rate_limited', { reessayerDansS: 12, cause: 'meta_rejected' }]);
    b.meta.refus = new MetaApiError(503, { message: 'Service unavailable', type: 'OAuthException', code: 2 });
    const indispo = await refus(outil('add_meta_agent_faq').executer(b.deps, T, { question: 'Q', answer: 'R' }, PERSONNE));
    expect([indispo.code, indispo.message]).toEqual(['unavailable', 'Meta ne répond pas pour l’instant : Service unavailable']);
    b.meta.refus = new Error('réseau coupé');
    const panne = await outil('add_meta_agent_faq').executer(b.deps, T, { question: 'Q', answer: 'R' }, PERSONNE).then(() => null, (e: unknown) => e);
    expect(panne).not.toBeInstanceOf(RefusOutil);
  });
});

describe('l’import de FAQ', () => {
  const ITEMS = [
    { question: 'Quels sont vos horaires ?', answer: 'De 9 h à 19 h.' },
    { question: 'Livrez-vous ?', answer: 'Oui.' },
  ];

  it('l’aperçu dit ce qui serait créé et changé, sans rien écrire chez Meta', async () => {
    const b = banc();
    const r = await outil('preview_meta_agent_faq_import').executer(b.deps, T, { items: ITEMS }, PERSONNE);
    expect(r).toEqual({
      source: 'items', total: 2,
      to_create_count: 1, to_create: [{ question: 'Livrez-vous ?', answer: 'Oui.' }],
      to_update_count: 1, to_update: [{ faq_id: 'f1', question: 'Quels sont vos horaires ?', answer: 'De 9 h à 19 h.' }],
      unchanged: 0,
    });
    expect(b.meta.appels).toEqual([`listFaqs ${PN}`]);
  });

  it('une source et une seule, dans les bornes annoncées', async () => {
    const b = banc();
    const p = outil('preview_meta_agent_faq_import');
    expect((await refus(p.executer(b.deps, T, { items: ITEMS, csv: 'q,a' }, PERSONNE))).message).toContain('une source et une seule');
    expect((await refus(p.executer(b.deps, T, {}, PERSONNE))).message).toContain('une source et une seule');
    expect((await refus(p.executer(b.deps, T, { items: Array.from({ length: 501 }, () => ITEMS[0]) }, PERSONNE))).message).toContain('500');
    expect((await refus(p.executer(b.deps, T, { items: [] }, PERSONNE))).message).toContain('aucune paire');
    expect(p.entree.properties.items?.maxItems).toBe(500);
  });

  it('l’import crée, met à jour, puis s’arrête au premier refus en disant ce qui reste ; le relancer reprend', async () => {
    const b = banc();
    const imp = outil('import_meta_agent_faq');
    b.meta.refus = new MetaApiError(400, { message: 'Invalid', type: 'OAuthException', code: 100, error_user_msg: 'Refusée.' });
    const r1 = await imp.executer(b.deps, T, { items: ITEMS }, PERSONNE) as Record<string, unknown>;
    expect(r1).toMatchObject({ source: 'items', created: 0, updated: 0, remaining: 2, failed: { question: 'Livrez-vous ?' } });
    const r2 = await imp.executer(b.deps, T, { items: ITEMS }, PERSONNE) as Record<string, unknown>;
    expect(r2).toMatchObject({ created: 1, updated: 1, unchanged: 0, remaining: 0, failed: null, ids: { created: ['f2'], updated: ['f1'] } });
    const r3 = await imp.executer(b.deps, T, { items: ITEMS }, PERSONNE) as Record<string, unknown>;
    expect(r3).toMatchObject({ created: 0, updated: 0, unchanged: 2, remaining: 0 });
  });

  it('🔴 un appel écrit au plus ECRITURES_PAR_IMPORT entrées, l’appel suivant finit sans doublon', async () => {
    const b = banc();
    const items = Array.from({ length: ECRITURES_PAR_IMPORT + 3 }, (_, i) => ({ question: `Question ${i} ?`, answer: 'Oui.' }));
    const imp = outil('import_meta_agent_faq');
    const r1 = await imp.executer(b.deps, T, { items }, PERSONNE) as Record<string, unknown>;
    expect(r1).toMatchObject({ created: ECRITURES_PAR_IMPORT, remaining: 3, failed: null });
    const r2 = await imp.executer(b.deps, T, { items }, PERSONNE) as Record<string, unknown>;
    expect(r2).toMatchObject({ created: 3, unchanged: ECRITURES_PAR_IMPORT, remaining: 0, failed: null });
    expect(b.meta.faqs.length).toBe(1 + ECRITURES_PAR_IMPORT + 3);
  });
});

describe('les compétences', () => {
  it('sans agent configuré, la liste est vide et l’ajout est refusé', async () => {
    const b = banc();
    b.meta.settings = null;
    expect(await outil('list_meta_agent_skills').executer(b.deps, T, {}, null)).toEqual({ agent_id: null, skills: [] });
    const r = await refus(outil('add_meta_agent_skill').executer(b.deps, T, { title: 'retours', description: 'Quand ?', instructions: 'Quoi.' }, PERSONNE));
    expect(r.code).toBe('conflict');
  });

  it('se listent avec leur état de relecture, et s’ajoutent par titre, déclencheur et instructions', async () => {
    const b = banc();
    expect(await outil('list_meta_agent_skills').executer(b.deps, T, {}, null)).toEqual({
      agent_id: 'ag-1',
      skills: [{ skill_id: 's1', title: 'retours', description: 'Quand le client parle de retour', instructions: 'Trente jours.', instructions_truncated: false, status: 'active' }],
    });
    await outil('add_meta_agent_skill').executer(b.deps, T, { title: 'Livraison', description: 'Quand le client parle de livraison', instructions: 'Sous 48 h.' }, PERSONNE);
    expect(b.meta.appels).toContain(`createSkill ${PN} ag-1 livraison | Quand le client parle de livraison | Sous 48 h.`);
  });

  it('la liste donne un extrait des longues instructions, skill_id les donne entières', async () => {
    const b = banc();
    b.meta.skills.push({ id: 's2', title: 'longue', description: 'Toujours', skill: 'x'.repeat(600), status: 'active' });
    const l = outil('list_meta_agent_skills');
    const liste = await l.executer(b.deps, T, {}, null) as { skills: Array<{ instructions: string; instructions_truncated: boolean }> };
    expect([liste.skills[1]!.instructions.length, liste.skills[1]!.instructions_truncated]).toEqual([500, true]);
    const une = await l.executer(b.deps, T, { skill_id: 's2' }, null) as { skills: Array<Record<string, unknown>> };
    expect(une.skills).toEqual([{ skill_id: 's2', title: 'longue', description: 'Toujours', instructions: 'x'.repeat(600), status: 'active' }]);
    expect((await refus(l.executer(b.deps, T, { skill_id: 's9' }, null))).code).toBe('not_found');
  });

  it('refuse un titre hors de l’alphabet annoncé, et nomme les instructions par leur nom', async () => {
    const b = banc();
    const a = outil('add_meta_agent_skill');
    expect((await refus(a.executer(b.deps, T, { title: 'politique de retour', description: 'Q', instructions: 'R' }, PERSONNE))).message).toContain('title invalide');
    expect((await refus(a.executer(b.deps, T, { title: 'retours', description: 'Q' }, PERSONNE))).message).toBe('instructions requis (les instructions elles-mêmes)');
    expect(a.entree.properties.title).toMatchObject({ maxLength: 64, pattern: '^[a-z0-9]+(-[a-z0-9]+)*$' });
  });

  it('🔴 une suppression laisse sa ligne à l’historique', async () => {
    const b = banc();
    await outil('delete_meta_agent_skill').executer(b.deps, T, { skill_id: 's1' }, PERSONNE);
    expect(b.suppressions).toMatchObject([{ element: 'competence', cible: 's1', libelle: 'Consigne : retours', acteurId: MOI }]);
  });
});

describe('le bac à sable', () => {
  it('joue le message sur le numéro de l’espace, rend la réponse et l’archive', async () => {
    const b = banc();
    const r = await outil('test_meta_agent').executer(b.deps, T, { message: '  Vous ouvrez quand ?  ' }, PERSONNE);
    expect(r).toEqual({
      response: 'Nous ouvrons à 9 h.', conversation_id: 'conv-1', hand_off_reason: null, no_response_reason: null, quick_replies: ['Merci'],
    });
    expect(b.meta.appels).toEqual([`test ${PN} Vous ouvrez quand ? -`]);
    expect(b.essais).toEqual([{
      conversationId: 'conv-1', message: 'Vous ouvrez quand ?', reponse: 'Nous ouvrons à 9 h.', raisonPassage: null, raisonSansReponse: null,
    }]);
  });

  it('poursuit une conversation d’essai, et une archive en panne ne fait pas échouer l’essai', async () => {
    const b = banc({ essaisEnPanne: true });
    const r = await outil('test_meta_agent').executer(b.deps, T, { message: 'Et le dimanche ?', conversation_id: 'conv-1' }, PERSONNE);
    expect(r).toMatchObject({ response: 'Nous ouvrons à 9 h.', conversation_id: 'conv-1' });
    expect(b.meta.appels).toEqual([`test ${PN} Et le dimanche ? conv-1`]);
  });

  it('borne le message et l’identifiant de conversation comme la route, et exige une personne', async () => {
    const b = banc();
    const t = outil('test_meta_agent');
    expect((await refus(t.executer(b.deps, T, { message: 'x'.repeat(4097) }, PERSONNE))).message).toContain('4096');
    expect((await refus(t.executer(b.deps, T, { message: 'x', conversation_id: 'c'.repeat(257) }, PERSONNE))).message).toContain('256');
    expect((await refus(t.executer(b.deps, T, { message: 'x' }, null))).code).toBe('forbidden');
    expect(b.meta.appels).toEqual([]);
  });

  it('les derniers essais du numéro de l’espace se relisent chez nous', async () => {
    const b = banc();
    expect(await outil('list_meta_agent_tests').executer(b.deps, T, {}, null)).toEqual({
      tests: [{
        at: '2026-12-04T20:00:00.000Z', conversation_id: 'conv-1', message: 'Bonjour', response: null,
        hand_off_reason: 'customer_request', no_response_reason: null,
      }],
    });
    expect(b.clientsOuverts).toEqual([]);
  });
});

describe('les messages interactifs (livraison 7.2)', () => {
  it('se listent tels que la console les montre', async () => {
    const b = banc();
    expect(await outil('list_meta_agent_interactive_messages').executer(b.deps, T, {}, null)).toEqual({
      interactive_messages: [{
        message_id: 'm1', title: 'boutons-rdv', type: 'interactive_reply_buttons', active: true,
        instructions: 'Quand : le client veut un rendez-vous\nTrois boutons : matin, midi, soir.', instructions_truncated: false,
        form_id: null, created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-01T00:00:00.000Z',
      }],
    });
  });

  it('la liste coupe les longues consignes, message_id rend la consigne entière', async () => {
    const b = banc();
    b.meta.messages[0]!.consigne = 'y'.repeat(700);
    const l = outil('list_meta_agent_interactive_messages');
    const liste = await l.executer(b.deps, T, {}, null) as { interactive_messages: Array<{ instructions: string; instructions_truncated: boolean }> };
    expect([liste.interactive_messages[0]!.instructions.length, liste.interactive_messages[0]!.instructions_truncated]).toEqual([500, true]);
    const un = await l.executer(b.deps, T, { message_id: 'm1' }, null) as { interactive_messages: Array<Record<string, unknown>> };
    expect(un.interactive_messages[0]).toMatchObject({ instructions: 'y'.repeat(700) });
    expect(un.interactive_messages[0]).not.toHaveProperty('instructions_truncated');
    expect((await refus(l.executer(b.deps, T, { message_id: 'm9' }, null))).code).toBe('not_found');
  });

  it('se créent comme dans la console, et un formulaire doit être un formulaire publié de l’espace', async () => {
    const b = banc();
    const c = outil('create_meta_agent_interactive_message');
    const ok = await c.executer(b.deps, T, { title: 'Avis', type: 'cta_url', instructions: 'Un lien vers les avis.' }, PERSONNE);
    expect(ok).toMatchObject({ message_id: 'm2', title: 'avis', type: 'cta_url', active: true, form_id: null });
    expect(b.meta.appels).toContain(`creerMessageInteractif ${PN} avis cta_url -`);
    expect((await refus(c.executer(b.deps, T, { title: 'devis', type: 'flow', instructions: 'Le devis.', form_id: '999' }, PERSONNE))).message)
      .toContain('form_id : ce formulaire n’est pas un formulaire publié de cet espace');
    expect(b.meta.appels.filter((a) => a.startsWith('creerMessageInteractif')), 'le refus du formulaire passe avant Meta').toEqual([`creerMessageInteractif ${PN} avis cta_url -`]);
    expect((await refus(c.executer(b.deps, T, { title: 'devis', type: 'flow', instructions: 'Le devis.' }, PERSONNE))).message)
      .toBe('form_id : un formulaire est requis pour un message de type formulaire');
    await c.executer(b.deps, T, { title: 'devis', type: 'flow', instructions: 'Le devis.', form_id: '123' }, PERSONNE);
    expect(b.meta.appels).toContain(`creerMessageInteractif ${PN} devis flow 123`);
    expect((await refus(c.executer(b.deps, T, { title: 'x', type: 'sondage', instructions: 'Q' }, PERSONNE))).message).toContain('type inconnu');
    expect((await refus(c.executer(b.deps, T, { title: 'x', type: 'image', instructions: 'é'.repeat(10_001) }, PERSONNE))).message)
      .toMatch(/^instructions trop long/);
  });

  it('une modification ne change que les champs fournis, jamais le type', async () => {
    const b = banc();
    const u = outil('update_meta_agent_interactive_message');
    await u.executer(b.deps, T, { message_id: 'm1', active: false }, PERSONNE);
    expect(b.meta.appels).toContain(`modifierMessageInteractif ${PN} m1 {"actif":false}`);
    expect((await refus(u.executer(b.deps, T, { message_id: 'm1' }, PERSONNE))).message).toContain('rien à changer');
    expect((await refus(u.executer(b.deps, T, { message_id: '../x', title: 'a' }, PERSONNE))).message).toContain('identifiant de message interactif invalide');
    expect(u.phraseClesInconnues?.(['type'])).toBe('le type et le formulaire ne se changent pas : supprimez ce message et recréez-le');
    expect(u.phraseClesInconnues?.(['couleur'])).toBeUndefined();
  });

  it('🔴 une suppression laisse sa ligne à l’historique', async () => {
    const b = banc();
    expect(await outil('delete_meta_agent_interactive_message').executer(b.deps, T, { message_id: 'm1' }, PERSONNE)).toEqual({ deleted: 'm1' });
    expect(b.suppressions).toMatchObject([{ element: 'message_interactif', cible: 'm1', libelle: 'Message interactif : boutons-rdv', acteurId: MOI }]);
  });
});

describe('les sites et les documents (livraison 7.2)', () => {
  it('un site s’ajoute par son adresse, se liste avec sa lecture par Meta, et sa suppression se journalise', async () => {
    const b = banc();
    await outil('add_meta_agent_website').executer(b.deps, T, { url: 'https://www.velos.fr' }, PERSONNE);
    expect(await outil('list_meta_agent_websites').executer(b.deps, T, {}, null)).toEqual({
      websites: [{ website_id: 'w1', url: 'https://www.velos.fr', crawl_status: 'pending', pages_crawled: null, last_crawled_at: null }],
    });
    expect((await refus(outil('add_meta_agent_website').executer(b.deps, T, { url: 'velos' }, PERSONNE))).message).toContain('URL invalide');
    await outil('delete_meta_agent_website').executer(b.deps, T, { website_id: 'w1' }, PERSONNE);
    expect(b.suppressions).toMatchObject([{ element: 'site', cible: 'w1', libelle: 'Site : https://www.velos.fr', acteurId: MOI }]);
  });

  it('un document se télécharge depuis son adresse, se dépose avec le type de son extension, et Meta ne dit pas l’avoir lu', async () => {
    const b = banc();
    const r = await outil('add_meta_agent_file').executer(b.deps, T, { url: 'https://cdn.velos.fr/tarifs.pdf', name: 'Tarifs 2027.pdf' }, PERSONNE);
    expect(r).toEqual({ file: { file_id: 'd1', file_name: 'Tarifs 2027.pdf', status: 'processing', created_at: null }, indexing_unknown: true });
    expect(b.telechargements).toEqual(['https://cdn.velos.fr/tarifs.pdf']);
    expect(b.meta.appels).toContain(`uploadFile ${PN} Tarifs 2027.pdf application/pdf 8`);
    expect([b.places, b.consommations]).toEqual([0, 1]);
    expect(await outil('list_meta_agent_files').executer(b.deps, T, {}, null)).toEqual({
      files: [{ file_id: 'd0', file_name: 'ancien.pdf', status: 'ready', created_at: null }, { file_id: 'd1', file_name: 'Tarifs 2027.pdf', status: 'processing', created_at: null }],
    });
  });

  it('le type d’un document se lit sur son extension, et son contenu doit y répondre', async () => {
    const b = banc();
    const a = outil('add_meta_agent_file');
    b.contenu = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    await a.executer(b.deps, T, { url: 'https://cdn.velos.fr/guide', name: 'Guide.docx' }, PERSONNE);
    b.contenu = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
    await a.executer(b.deps, T, { url: 'https://cdn.velos.fr/photo', name: 'Atelier.JPEG' }, PERSONNE);
    expect(b.meta.appels.filter((x) => x.startsWith('uploadFile'))).toEqual([
      `uploadFile ${PN} Guide.docx application/vnd.openxmlformats-officedocument.wordprocessingml.document 6`,
      `uploadFile ${PN} Atelier.JPEG image/jpeg 5`,
    ]);
    b.contenu = Buffer.from('<!DOCTYPE html><html>Drive</html>');
    const page = await refus(a.executer(b.deps, T, { url: 'https://drive.example.com/view', name: 'Tarifs.pdf' }, PERSONNE));
    expect([page.code, page.message]).toEqual(['unsupported', 'l’adresse ne rend pas un fichier pdf : sans doute une page web (un lien de partage qui affiche le fichier au lieu de le télécharger)']);
    b.contenu = Buffer.alloc(0);
    expect((await refus(a.executer(b.deps, T, { url: 'https://cdn.velos.fr/vide.pdf', name: 'vide.pdf' }, PERSONNE))).message).toBe('fichier vide');
    expect(b.places).toBe(0);
  });

  it('un dépôt passe par le plafond des opérations lourdes, après le numéro et avant le téléchargement', async () => {
    const sans = banc({ numero: null });
    expect((await refus(outil('add_meta_agent_file').executer(sans.deps, T, { url: 'https://cdn.velos.fr/a.pdf', name: 'a.pdf' }, PERSONNE))).code).toBe('conflict');
    expect([sans.telechargements, sans.consommations]).toEqual([[], 0]);
    const b = banc();
    b.plafondLibre = false;
    expect((await refus(outil('add_meta_agent_file').executer(b.deps, T, { url: 'https://cdn.velos.fr/a.pdf', name: 'a.pdf' }, PERSONNE))).code).toBe('rate_limited');
    expect([b.telechargements, b.places]).toEqual([[], 0]);
  });

  it('un dépôt que Meta accepte sans corps lisible reste un dépôt fait', async () => {
    const b = banc();
    (b.meta as unknown as { uploadFile: () => Promise<null> }).uploadFile = async () => null;
    expect(await outil('add_meta_agent_file').executer(b.deps, T, { url: 'https://cdn.velos.fr/a.pdf', name: 'a.pdf' }, PERSONNE)).toEqual({ file: null, indexing_unknown: true });
  });

  it('chaque onglet qu’une écriture ouvre existe dans la page de l’agent de Meta', () => {
    const page = readFileSync(resolve(__dirname, '../web/app/mba/parametres/page.tsx'), 'utf8');
    const onglets = /const ONGLETS = \[([^\]]+)\] as const;/.exec(page)?.[1];
    expect(onglets, 'la liste des onglets de la page n’est plus là où ce test la cherche').toBeTruthy();
    for (const o of ['business', 'faq', 'competences', 'test', 'messages_interactifs', 'sites', 'fichiers', 'apercu', 'activation', 'outils']) expect(onglets, o).toContain(`'${o}'`);
  });

  it('refuse une extension que Meta ne prend pas, un fichier refusé au téléchargement, et sans place libre', async () => {
    const b = banc();
    const a = outil('add_meta_agent_file');
    expect((await refus(a.executer(b.deps, T, { url: 'https://cdn.velos.fr/notes.txt', name: 'notes.txt' }, PERSONNE))).code).toBe('unsupported');
    expect(b.telechargements).toEqual([]);
    b.refusTelechargement = 'fichier trop lourd (20 Mo au plus)';
    expect((await refus(a.executer(b.deps, T, { url: 'https://cdn.velos.fr/gros.pdf', name: 'gros.pdf' }, PERSONNE))).code).toBe('too_large');
    expect(b.places).toBe(0);
    b.placeLibre = false;
    expect((await refus(a.executer(b.deps, T, { url: 'https://cdn.velos.fr/a.pdf', name: 'a.pdf' }, PERSONNE))).code).toBe('rate_limited');
  });

  it('🔴 la suppression d’un document se journalise', async () => {
    const b = banc();
    await outil('delete_meta_agent_file').executer(b.deps, T, { file_id: 'd0' }, PERSONNE);
    expect(b.suppressions).toMatchObject([{ element: 'fichier', cible: 'd0', libelle: 'Document : ancien.pdf', acteurId: MOI }]);
  });
});

describe('les réglages, l’interrupteur, le plafond et le tableau (livraison 7.3)', () => {
  const ecrits = (b: Banc, geste: string) => b.meta.appels.filter((a) => a.startsWith(geste));

  it('update_meta_agent_settings ne change que les champs donnés, et l’audience reste celle que Meta tient', async () => {
    const b = banc();
    const r = await outil('update_meta_agent_settings').executer(b.deps, T, { never_say_phrases: [' gratuit ', 'promo'], follow_up: true }, PERSONNE);
    expect(ecrits(b, 'putSettings')).toEqual([`putSettings ${PN} ag-1`]);
    expect(b.meta.settings).toEqual({
      agent_id: 'ag-1', rollout: { enabled: true }, ai_audience: 'ALLOWLISTED_ONLY', followup: { enabled: true }, never_say_phrases: ['gratuit', 'promo'],
    });
    expect(r).toEqual({ settings: { switched_on: true, audience: 'ALLOWLISTED_ONLY', follow_up: true, never_say_phrases: ['gratuit', 'promo'], hand_off: null } });
    // Une liste vide efface les phrases interdites.
    await outil('update_meta_agent_settings').executer(b.deps, T, { never_say_phrases: [] }, PERSONNE);
    expect(b.meta.settings?.never_say_phrases).toEqual([]);
    expect([b.choixPassage, b.suppressions]).toEqual([[], []]);
  });

  it('le message de passage va avec son choix, CUSTOM exige le texte, et le choix accepté par Meta est gardé en base', async () => {
    const b = banc({ modePassage: 'never' });
    const u = outil('update_meta_agent_settings');
    expect((await refus(u.executer(b.deps, T, { hand_off_message: 'Un conseiller arrive.' }, PERSONNE))).message)
      .toBe('hand_off_message s’envoie avec hand_off_message_selection');
    expect((await refus(u.executer(b.deps, T, { hand_off_message_selection: 'CUSTOM' }, PERSONNE))).message)
      .toBe('hand_off_message requis avec hand_off_message_selection CUSTOM');
    expect(ecrits(b, 'putSettings')).toEqual([]);
    await u.executer(b.deps, T, { hand_off_message_selection: 'CUSTOM', hand_off_message: ' Un conseiller arrive. ' }, PERSONNE);
    // Sans hand_off_enabled, l'interrupteur du passage suit le mode de l'espace (« jamais » ici) : Meta refuse un bloc sans lui.
    expect(b.meta.settings?.handoff).toEqual({ enabled: false, message: 'Un conseiller arrive.', message_selection: 'CUSTOM' });
    expect(b.choixPassage).toEqual([{ message_selection: 'CUSTOM', message: 'Un conseiller arrive.' }]);
  });

  it('🔴 un choix de message que Meta refuse n’entre pas en base, et le refus porte la phrase de Meta', async () => {
    const b = banc();
    b.meta.refus = new MetaApiError(400, { message: 'Invalid parameter', type: 'OAuthException', code: 100, error_user_msg: 'Message trop long.' });
    const r = await refus(outil('update_meta_agent_settings').executer(b.deps, T, { hand_off_message_selection: 'AGENT' }, PERSONNE));
    expect([r.code, r.message]).toEqual(['invalid_args', 'Meta a refusé : Message trop long.']);
    expect(b.choixPassage).toEqual([]);
  });

  it('refuse sans personne, sans rien à changer, ou sur une valeur hors de son type, sans rien écrire', async () => {
    const b = banc();
    const u = outil('update_meta_agent_settings');
    expect((await refus(u.executer(b.deps, T, { follow_up: true }, null))).code).toBe('forbidden');
    expect((await refus(u.executer(b.deps, T, {}, PERSONNE))).message).toContain('rien à changer');
    expect((await refus(u.executer(b.deps, T, { never_say_phrases: ['ok', ' '] }, PERSONNE))).code).toBe('invalid_args');
    expect((await refus(u.executer(b.deps, T, { never_say_phrases: 'promo' }, PERSONNE))).code).toBe('invalid_args');
    expect((await refus(u.executer(b.deps, T, { follow_up: 'oui' }, PERSONNE))).message).toContain('follow_up');
    expect((await refus(u.executer(b.deps, T, { hand_off_message_selection: 'HUMAN' }, PERSONNE))).message).toContain('DEFAULT, AGENT ou CUSTOM');
    expect(u.phraseClesInconnues?.(['audience'])).toContain('set_default_responder');
    // Le passage lui-même suit le mode de l'espace, que le balayage réapplique : l'outil ne l'écrit pas chez Meta.
    expect(u.phraseClesInconnues?.(['hand_off_enabled'])).toContain('set_meta_agent_hand_off_mode');
    expect(u.phraseClesInconnues?.(['couleur'])).toBeUndefined();
    expect(ecrits(b, 'putSettings')).toEqual([]);
  });

  it('set_meta_agent_active éteint l’agent chez Meta sans toucher au reste de ses réglages, puis notre drapeau', async () => {
    const b = banc();
    expect(await outil('set_meta_agent_active').executer(b.deps, T, { enabled: false }, PERSONNE))
      .toEqual({ enabled: false, at_meta: 'applied', phone_number_id: PN, responder: 'equipe' });
    expect(b.meta.settings).toMatchObject({ rollout: { enabled: false }, never_say_phrases: ['promo'], ai_audience: 'ALLOWLISTED_ONLY', followup: { enabled: false } });
    expect(b.drapeaux).toEqual([false]);
  });

  it('🔴 allumé quand l’équipe répond, il deviendrait le répondeur : PRÉPARÉ (CSM, lot 2, B1) ; au clic, la liste, le rollout, la consigne STOP, puis il répond à tous', async () => {
    const b = banc();
    b.meta.settings = { ...b.meta.settings!, rollout: { enabled: false } };
    const prepare = await outil('set_meta_agent_active').executer(b.deps, T, { enabled: true }, PERSONNE) as {
      recapitulatif: string[]; go_live: { go_live_id: string; bouton: string }; a_savoir: string;
    };
    expect(prepare.go_live.bouton).toBe('Allumer l’agent de Meta et le faire répondre');
    expect(prepare.recapitulatif[0]).toMatch(/^L’agent de Meta s’allume chez Meta dès votre clic, et répond au client : à toute personne qui écrit/);
    expect(prepare.recapitulatif).toContain('Aujourd’hui, c’est l’équipe qui répond.');
    expect(prepare.a_savoir).toMatch(/^Rien n’a changé : un administrateur clique « Allumer l’agent de Meta et le faire répondre »/);
    // Rien n'est écrit, ni chez Meta (la seule question posée : l'agent peut-il s'allumer ?) ni chez nous.
    expect([b.drapeaux, ecrits(b, 'putSettings'), ecrits(b, 'createSkill')]).toEqual([[], [], []]);
    expect(b.meta.settings).toMatchObject({ rollout: { enabled: false }, ai_audience: 'ALLOWLISTED_ONLY' });
    // Le clic d'un administrateur : l'état final de l'interrupteur.
    const clic = await accepter(b.oui.deps, T, prepare.go_live.go_live_id, ADMIN);
    expect(clic.ok && clic.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'branche' } }] });
    expect(b.meta.settings).toMatchObject({ rollout: { enabled: true }, ai_audience: 'EVERYONE' });
    expect(ecrits(b, 'createSkill')).toEqual([expect.stringContaining('arret-des-messages')]);
    expect(b.drapeaux).toEqual([true]);
    expect(await b.deps.agentMeta.reglages.get(T)).toMatchObject({ mbaEnabled: true, repondeurMode: 'mba' });
  });

  it('🔴 allumé quand l’équipe répond mais l’agent ne peut pas s’allumer (aucun numéro, pas ouvert par Meta) : refusé à la préparation, sans bouton', async () => {
    for (const b of [banc({ numero: null }), banc()]) {
      b.meta.eligible = false;
      const r = await refus(outil('set_meta_agent_active').executer(b.deps, T, { enabled: true }, PERSONNE));
      expect(r.message).toMatch(/l’agent de Meta n’est pas disponible sur cet espace/);
      expect([b.drapeaux, ecrits(b, 'putSettings'), b.oui.store.lignes.size]).toEqual([[], [], 0]);
    }
  });

  it('avec un autre répondeur, allumé il reste en veille : la liste, et seuls les contacts qu’un scénario lui confie', async () => {
    const b = banc({ repondeur: 'agent' });
    b.meta.settings = { ...b.meta.settings!, rollout: { enabled: false } };
    expect(await outil('set_meta_agent_active').executer(b.deps, T, { enabled: true }, PERSONNE))
      .toEqual({ enabled: true, at_meta: 'applied', phone_number_id: PN, responder: 'agent' });
    expect(b.meta.settings).toMatchObject({ rollout: { enabled: true }, ai_audience: 'ALLOWLISTED_ONLY' });
  });

  it('éteint quand il est le répondeur : l’équipe reprend, et son audience revient à la liste', async () => {
    const b = banc({ repondeur: 'mba' });
    b.meta.settings = { ...b.meta.settings!, ai_audience: 'EVERYONE' };
    expect(await outil('set_meta_agent_active').executer(b.deps, T, { enabled: false }, PERSONNE))
      .toEqual({ enabled: false, at_meta: 'applied', phone_number_id: PN, responder: 'equipe' });
    expect(b.meta.settings).toMatchObject({ rollout: { enabled: false }, ai_audience: 'ALLOWLISTED_ONLY' });
  });

  it('🔴 les descriptions disent ce que l’interrupteur et le plafond font vraiment', () => {
    expect(outil('set_meta_agent_active').description).toContain('it would BECOME the workspace default responder and answer EVERY customer');
    expect(outil('set_meta_agent_active').description).toMatch(/that is PREPARED, like set_default_responder in mode "mba"/);
    expect(outil('set_meta_agent_active').description).toContain('Say this to the person before the call.');
    for (const nom of ['get_meta_agent_budget', 'set_meta_agent_budget']) {
      const d = outil(nom).description;
      for (const mots of ['SPENDING cap', 'EACH conversation', 'NOT a spending cap', 'other workspaces included']) expect(d, `${nom} : ${mots}`).toContain(mots);
    }
    expect(outil('set_meta_agent_budget').entree.properties.unit?.description).toContain('not a spending cap');
  });

  it('sans agent à piloter (aucun numéro, numéro pas ouvert par Meta), allumé en veille : seul notre drapeau change, et l’outil le dit', async () => {
    const sans = banc({ numero: null, repondeur: 'agent' });
    // Sans agent à piloter, la règle du drapeau joue quand même : l'outil rend le répondeur qui en résulte.
    expect(await outil('set_meta_agent_active').executer(sans.deps, T, { enabled: true }, PERSONNE))
      .toEqual({ enabled: true, at_meta: 'no_number', phone_number_id: null, responder: 'agent' });
    expect([sans.drapeaux, sans.clientsOuverts]).toEqual([[true], []]);
    const b = banc({ repondeur: 'agent' });
    b.meta.eligible = false;
    expect(await outil('set_meta_agent_active').executer(b.deps, T, { enabled: true }, PERSONNE))
      .toEqual({ enabled: true, at_meta: 'not_eligible', phone_number_id: PN, responder: 'agent' });
    expect([b.drapeaux, ecrits(b, 'putSettings')]).toEqual([[true], []]);
  });

  it('🔴 un état illisible ou un refus de Meta ne change rien chez nous, et se dit avec la phrase de la console', async () => {
    const b = banc();
    const s = outil('set_meta_agent_active');
    b.meta.illisible = new Error('réseau');
    const illisible = await refus(s.executer(b.deps, T, { enabled: false }, PERSONNE));
    expect([illisible.code, illisible.message]).toEqual(['unavailable', ETAT_META_ILLISIBLE]);
    b.meta.illisible = null;
    b.meta.refus = new MetaApiError(400, { message: 'Invalid parameter', type: 'OAuthException', code: 100 });
    const refuse = await refus(s.executer(b.deps, T, { enabled: false }, PERSONNE));
    expect([refuse.code, refuse.message]).toEqual(['conflict', META_A_REFUSE]);
    expect(b.drapeaux).toEqual([]);
    expect((await refus(s.executer(b.deps, T, { enabled: 'oui' }, PERSONNE))).code).toBe('invalid_args');
    expect((await refus(s.executer(b.deps, T, { enabled: true }, null))).code).toBe('forbidden');
    expect(b.drapeaux).toEqual([]);
  });

  it('un numéro relié par 360dialog : la phrase des autres outils, jamais « réessayez », et rien d’écrit', async () => {
    const b = banc({ dialog360: true });
    const r = await refus(outil('set_meta_agent_active').executer(b.deps, T, { enabled: true }, PERSONNE));
    expect([r.code, r.message]).toEqual(['conflict', 'Cette fonction n’est pas disponible pour un numéro relié par 360dialog.']);
    expect(b.drapeaux).toEqual([]);
  });

  it('get_meta_agent_budget lit le plafond sur le Business Manager du compte WhatsApp, relu chez Meta', async () => {
    const b = banc();
    const g = outil('get_meta_agent_budget');
    expect(await g.executer(b.deps, T, {}, null)).toEqual({ cap: null, other_caps: 0, business: 'Vélos SAS' });
    b.meta.budgets = [
      { budget_id: 'b1', unit_type: 'ai_turn', time_window: 'thirty_days', max_budget: 500 },
      { budget_id: 'b2', unit_type: 'token', time_window: 'one_day', max_budget: 9000 },
    ];
    expect(await g.executer(b.deps, T, {}, null)).toEqual({
      cap: { unit: 'ai_turn', window: 'thirty_days', max: 500, applies_to: 'each_conversation', spending_cap: false }, other_caps: 1, business: 'Vélos SAS',
    });
    expect([b.wabasLus, b.meta.appels]).toEqual([['waba-1', 'waba-1'], ['lireBudgets bm-1', 'lireBudgets bm-1']]);
  });

  it('sans compte relié ou sans Business Manager connu, la phrase de la console ; un 403 de Meta, la sienne', async () => {
    for (const o of [{ waba: null }, { bm: null }]) {
      const b = banc(o);
      const r = await refus(outil('get_meta_agent_budget').executer(b.deps, T, {}, null));
      expect([r.code, r.message]).toEqual(['conflict', SANS_ENTREPRISE]);
      expect(b.meta.appels).toEqual([]);
    }
    const b = banc();
    b.meta.refusBudgets = new MetaApiError(403, { message: 'The agent budget API is not enabled for this business integration', type: 'OAuthException', code: 200 });
    for (const [nom, args] of [['get_meta_agent_budget', {}], ['set_meta_agent_budget', { remove_cap: true }]] as const) {
      const r = await refus(outil(nom).executer(b.deps, T, args, PERSONNE));
      expect([r.code, r.message], nom).toEqual(['conflict', 'Meta n’ouvre pas encore le plafond de l’agent à ce Business Manager (refus 403). Le plafond se règle alors dans WhatsApp Manager.']);
    }
    expect(ecrits(b, 'ecrireBudgets')).toEqual([]);
  });

  it('set_meta_agent_budget pose un plafond, le retire, et rend ce que Meta applique, relu', async () => {
    const b = banc();
    const s = outil('set_meta_agent_budget');
    expect(await s.executer(b.deps, T, { unit: 'ai_turn', window: 'seven_days', max: 200 }, PERSONNE)).toEqual({
      cap: { unit: 'ai_turn', window: 'seven_days', max: 200, applies_to: 'each_conversation', spending_cap: false }, other_caps: 0, business: 'Vélos SAS',
    });
    expect(await s.executer(b.deps, T, { remove_cap: true }, PERSONNE)).toEqual({ cap: null, other_caps: 0, business: 'Vélos SAS' });
    expect(ecrits(b, 'ecrireBudgets')).toEqual([
      'ecrireBudgets bm-1 [{"unit_type":"ai_turn","time_window":"seven_days","max_budget":200}]',
      'ecrireBudgets bm-1 []',
    ]);
  });

  it('🔴 Meta remplace TOUS les plafonds : un plafond posé ailleurs ne disparaît que sur replace_other_caps', async () => {
    const b = banc();
    b.meta.budgets = [
      { unit_type: 'ai_turn', time_window: 'thirty_days', max_budget: 500 },
      { unit_type: 'token', time_window: 'one_day', max_budget: 9000 },
    ];
    const s = outil('set_meta_agent_budget');
    for (const args of [{ remove_cap: true }, { unit: 'ai_turn', window: 'seven_days', max: 100, replace_other_caps: false }]) {
      const r = await refus(s.executer(b.deps, T, args, PERSONNE));
      expect([r.code, r.message]).toEqual(['conflict', 'Meta tient 1 autre(s) plafond(s) sur ce Business Manager, posé(s) ailleurs : les remplacer demande replace_other_caps']);
    }
    expect(ecrits(b, 'ecrireBudgets')).toEqual([]);
    await s.executer(b.deps, T, { unit: 'token', window: 'one_day', max: 1000, replace_other_caps: true }, PERSONNE);
    expect(b.meta.budgets).toEqual([{ unit_type: 'token', time_window: 'one_day', max_budget: 1000 }]);
  });

  it('🔴 un plafond en réponses ne prend la place du plafond de dépense en jetons que sur replace_spending_cap', async () => {
    const b = banc();
    b.meta.budgets = [{ unit_type: 'token', time_window: 'thirty_days', max_budget: 10_000_000 }];
    const s = outil('set_meta_agent_budget');
    const r = await refus(s.executer(b.deps, T, { unit: 'ai_turn', window: 'thirty_days', max: 500 }, PERSONNE));
    expect([r.code, r.message]).toEqual(['conflict', 'le plafond en jetons borne la dépense de tout le Business Manager ; un plafond en réponses ne borne que chaque conversation, pas la dépense : le mettre à sa place laisserait la dépense sans borne, ce que replace_spending_cap autorise']);
    expect(ecrits(b, 'ecrireBudgets')).toEqual([]);
    // Un autre plafond en jetons passe : la dépense reste bornée.
    expect(await s.executer(b.deps, T, { unit: 'token', window: 'seven_days', max: 2_000_000 }, PERSONNE))
      .toMatchObject({ cap: { unit: 'token', applies_to: 'business_manager', spending_cap: true } });
    expect(await s.executer(b.deps, T, { unit: 'ai_turn', window: 'thirty_days', max: 500, replace_spending_cap: true }, PERSONNE))
      .toMatchObject({ cap: { unit: 'ai_turn', spending_cap: false } });
    expect(b.meta.budgets).toEqual([{ unit_type: 'ai_turn', time_window: 'thirty_days', max_budget: 500 }]);
  });

  it('refuse un plafond incomplet, mêlé à son retrait, hors de ses valeurs, ou sans personne, sans rien demander à Meta', async () => {
    const b = banc();
    const s = outil('set_meta_agent_budget');
    const invalides: Array<Record<string, unknown>> = [
      {}, { remove_cap: false }, { remove_cap: false, unit: 'ai_turn', window: 'seven_days', max: 5 },
      { unit: 'ai_turn', window: 'seven_days' }, { remove_cap: true, max: 5 },
      { unit: 'euro', window: 'seven_days', max: 5 }, { unit: 'ai_turn', window: 'one_week', max: 5 },
      { unit: 'ai_turn', window: 'seven_days', max: 0 }, { unit: 'ai_turn', window: 'seven_days', max: 2.5 },
      { unit: 'ai_turn', window: 'seven_days', max: '100' },
    ];
    for (const args of invalides) expect((await refus(s.executer(b.deps, T, args, PERSONNE))).code, JSON.stringify(args)).toBe('invalid_args');
    expect((await refus(s.executer(b.deps, T, { remove_cap: true }, null))).code).toBe('forbidden');
    expect([b.meta.appels, b.wabasLus]).toEqual([[], []]);
  });

  it('get_meta_agent_stats rend le tableau des 30 jours ; une lecture en panne vaut null sans éteindre les autres', async () => {
    const b = banc();
    const r = await outil('get_meta_agent_stats').executer(b.deps, T, {}, null) as { period: { from: string; to: string } };
    expect(r).toEqual({
      period: { from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), to: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
      conversations: { answered: 12, waiting_for_team: 3 },
      tools: [{ name: 'EngageMe › add_tag', raw_name: 'ag-1_EngageMe__add_tag', conversations: 4, latency_ms: 850, success_rate: 0.75, error_rate: 0.25, timeout_rate: 0 }],
      events: [{ type: 'order_shipped', received: 9, handled: 8, latency_ms: 1200 }],
      messages_written: 42,
      price_per_message_usd: { min: 0.04, max: 0.05 },
    });
    expect(b.meta.appels).toContain(`insightsConversations ${PN} ${r.period.from} ${r.period.to}`);
    const panne = banc({ messages: async () => { throw new Error('base'); } });
    panne.meta.tableau.outils = new Error('Meta');
    panne.meta.tableau.conversations = new MetaApiError(500, null);
    expect(await outil('get_meta_agent_stats').executer(panne.deps, T, {}, null))
      .toMatchObject({ conversations: null, tools: null, events: [{ type: 'order_shipped' }], messages_written: null });
  });
});
