import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CompteChez360dialog } from '../src/meta/credentials';
import { ECRITURES_PAR_IMPORT } from '../src/mcp/outils-agent-meta';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { RefusOutil } from '../src/mcp/saisie';
import { MetaApiError } from '../src/meta/errors';
import type { AgentSettings, BusinessInfo, Faq, MbaClient, Skill } from '../src/mba/client';
import type { MbaRouteDeps } from '../src/http/mba';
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

  async isEligible(pn: string): Promise<boolean> { this.appels.push(`isEligible ${pn}`); return this.eligible; }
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
}

function banc(o: { numero?: string | null; messages?: () => Promise<number>; essaisEnPanne?: boolean; messageEnBase?: boolean; dialog360?: boolean } = {}): Banc {
  const meta = new FauxMeta();
  const suppressions: Banc['suppressions'] = [];
  const essais: EssaiMbaAEcrire[] = [];
  const clientsOuverts: string[] = [];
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
      phoneClientForTenant: async () => { throw new Error('inutile ici'); },
    },
    repo: {
      getTenantPhoneNumberId: async (tenant: string) => (tenant === T ? (o.numero === undefined ? PN : o.numero) : null),
      getTenantWabaId: async () => null,
      phoneNumberBelongsToTenant: async () => { throw new Error('les outils résolvent le numéro, ils ne le reçoivent pas'); },
    },
    reglages: {
      setMbaEnabled: async () => { throw new Error('inutile ici'); },
      get: async () => { throw new Error('inutile ici'); },
      horairesEffectifs: async () => { throw new Error('inutile ici'); },
      lireMessagePassage: async () => (o.messageEnBase ? { message_selection: 'CUSTOM' as const, message: 'Un conseiller vous répond.' } : null),
      poserMessagePassage: async () => { throw new Error('inutile ici'); },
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
  const b: Banc = { deps: {} as DepsMcp, meta, suppressions, essais, clientsOuverts, telechargements: [], refusTelechargement: null, contenu: Buffer.from('%PDF-1.7'), placeLibre: true, places: 0, plafondLibre: true, consommations: 0 };
  const medias = {
    telecharger: async (url: string, plafond: number) => {
      expect(plafond).toBe(20 * 1024 * 1024);
      b.telechargements.push(url);
      return b.refusTelechargement === null ? { octets: b.contenu } : { refus: b.refusTelechargement };
    },
    places: { prendre: () => { if (!b.placeLibre) return null; b.places += 1; return () => { b.places -= 1; }; } },
  };
  const couteux = { consommer: async (tenant: string) => { expect(tenant).toBe(T); b.consommations += 1; return { accepte: b.plafondLibre, attenteMs: 1000 }; } };
  b.deps = { agentMeta, medias, couteux } as unknown as DepsMcp;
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
    for (const nom of ['get_meta_agent', 'list_meta_agent_faq', 'list_meta_agent_tests']) {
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
      phone_number_id: PN, eligible: true, onboarded: true, agent_id: 'ag-1', messages_written: 42,
      settings: { switched_on: true, audience: 'ALLOWLISTED_ONLY', follow_up: false, never_say_phrases: ['promo'], hand_off: null },
    });
    const setup = r.setup as { tasks: Array<{ task: string; state: string }>; required_done: number };
    expect(setup.tasks.find((t) => t.task === 'faq')?.state).toBe('done');
    expect(setup.tasks.find((t) => t.task === 'business_info')?.state).toBe('done');
    expect(setup.tasks.every((t) => ['done', 'to_do', 'unknown'].includes(t.state))).toBe(true);
  });

  it('le message de passage gardé en base quand Meta cache le bloc, comme l’écran', async () => {
    const b = banc({ messageEnBase: true });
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
    for (const o of ['business', 'faq', 'competences', 'test', 'messages_interactifs', 'sites', 'fichiers']) expect(onglets, o).toContain(`'${o}'`);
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
