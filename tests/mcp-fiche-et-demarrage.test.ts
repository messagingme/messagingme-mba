import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { traiterMessage } from '../src/mcp/serveur';
import { lireMiseEnService, type DepsMiseEnService } from '../src/mcp/mise-en-service';
import { completerArguments } from '../src/agent/completer-arguments';
import { PEREMPTION_WHATSAPP_MS, verdictWhatsApp } from '../web/lib/partage/joignabilite';
import { RAISONS_RISQUE } from '../web/lib/partage/risque';
import { ADRESSES } from './parite/adresses';
import { CHAMPS } from './parite/champs';
import type { AnalyseEtResume, ContactFilters, ContactRow } from '../src/crm/contact-store.pg';
import type { ResumeContact } from '../src/crm/contact-history.pg';
import type { AnalyseDeFiche } from '../src/analysis/fiche';
import type { EtatDemarrage } from '../src/demarrage/store.pg';
import type { EtatConnexion } from '../src/otp/etat-connexion';

/**
 * LA FICHE ENTIÈRE ET « BIEN DÉMARRER » DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 7g-1) : deux lectures
 * étendues, qui sortent leurs routes des `enPartie` de la parité, et les décisions écrites dans la table.
 * - `get_contact` rend ce que montre la fiche de la console, sous des clés anglaises comme le reste de la fiche : le risque
 *   (`risk`), la joignabilité WhatsApp (`whatsapp_reachable`, le verdict du module partagé, jamais recalculé), le BSUID,
 *   et la péremption de l'analyse DANS `last_analysis` (`stale`, `summary_stale`), par la lecture de la route du résumé ;
 *   il désigne la fiche par son numéro OU par son identifiant, comme `block_contact`.
 * - `get_setup_state` rend la checklist « Bien démarrer » (`bien_demarrer`), lue par le dépôt de sa route, au mieux ;
 *   l'étape suivante ne change pas (`tests/mcp-mise-en-service.test.ts` le tient sur la lecture).
 * Les faux sont des classes dont la méthode lit `this`, comme les vrais dépôts : une méthode détachée lèverait ici.
 */
const T = 't1';
const AILLEURS = 't2';
const C = '11111111-1111-4111-8111-111111111111';
const TEL = '+33612345678';
const JOUR_MS = 86_400_000;
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;

const FICHE: ContactRow = {
  id: C, phoneE164: TEL, bsuid: 'FR.123456789', externalId: null, profileName: 'Camille', optInStatus: 'opted_in',
  fields: { prenom: 'Camille' }, tags: ['vip'], createdAt: '2026-09-01T10:00:00.000Z', blockedAt: null,
  whatsappJoignable: false, whatsappJoignableLe: new Date(Date.now() - 10 * JOUR_MS).toISOString(),
  risque: { niveau: 'eleve', score: 82, raisons: ['silence_60j', 'non_lu', 'negatif'], calculeLe: '2026-11-30T02:00:00.000Z' },
};
/** La copie de l'analyse sur la fiche (colonnes `analyse_*`) : celle que `last_analysis` rend. */
const ANALYSE: AnalyseDeFiche = {
  intention: 'suivi_commande', sentiment: 'negatif', satisfaction: 2, urgence: 8, resolue: false, sujet: 'Colis en retard',
  traiteePar: 'humain', action: 'rappeler', analyseLe: new Date('2026-11-29T10:00:00.000Z'),
  fenetreFin: new Date('2026-11-29T09:58:00.000Z'), conversationId: '00000000-0000-4000-8000-0000000000c1',
};
const DERNIERE = {
  intention: 'suivi_commande', sentiment: 'negatif', satisfaction: 2, urgence: 8, resolue: false, sujet: 'Colis en retard',
  traiteePar: 'humain', action: 'rappeler', analyseLe: '2026-11-29T10:00:00.000Z',
};
/** Le fil du résumé a reçu un message depuis l'analyse (`perime`), et c'est le plus récent du contact (`perimee`). */
const RESUME: ResumeContact = {
  texte: 'Le client attend son colis.', analyseLe: '2026-11-29T10:00:00.000Z', conversationId: ANALYSE.conversationId, conversations: 2,
  analysee: true, perime: true, derniereAnalyse: { ...DERNIERE, perimee: true }, lienConversation: null,
};

type Appel = { quoi: string; tenant: string; plus?: unknown };

/** Le magasin des contacts, réduit à ce que les deux outils lisent : la fiche n'existe que dans l'espace T. */
class FauxContacts {
  constructor(private readonly appels: Appel[], private readonly fiche: ContactRow, private readonly analyse: AnalyseDeFiche | null) {}
  async getById(tenant: string, id: string): Promise<ContactRow | null> {
    this.appels.push({ quoi: 'getById', tenant, plus: id });
    return tenant === T && id === this.fiche.id ? this.fiche : null;
  }
  async findByPhone(tenant: string, phone: string): Promise<ContactRow | null> {
    this.appels.push({ quoi: 'findByPhone', tenant, plus: phone });
    return tenant === T && phone === this.fiche.phoneE164 ? this.fiche : null;
  }
  async analysesEtResumes(tenant: string, ids: readonly string[]): Promise<Map<string, AnalyseEtResume>> {
    this.appels.push({ quoi: 'analyses', tenant, plus: [...ids] });
    // Comme le vrai magasin : une entrée par fiche trouvée, son analyse à `null` quand la fiche n'en porte pas de copie.
    return new Map(tenant === T ? [[this.fiche.id, { analyse: this.analyse, resume: this.analyse === null ? null : 'Le client attend son colis.' }]] : []);
  }
  async query(tenant: string, _f: ContactFilters, _limit: number, _offset: number): Promise<ContactRow[]> {
    this.appels.push({ quoi: 'query', tenant });
    return tenant === T ? [this.fiche] : [];
  }
}

/** Le dépôt de l'historique, réduit à la lecture du résumé (`resumeContact`, celle de la route). */
class FauxHistorique {
  constructor(private readonly appels: Appel[], private readonly resume: ResumeContact | 'panne') {}
  async resumeContact(tenant: string, id: string): Promise<ResumeContact | null> {
    this.appels.push({ quoi: 'resume', tenant, plus: id });
    if (this.resume === 'panne') throw new Error('connexion perdue');
    return tenant === T ? this.resume : null;
  }
}

function monter(o: { fiche?: ContactRow; analyse?: AnalyseDeFiche | null; resume?: ResumeContact | 'panne' } = {}) {
  const appels: Appel[] = [];
  const deps = {
    contacts: new FauxContacts(appels, o.fiche ?? FICHE, o.analyse === undefined ? ANALYSE : o.analyse),
    historiqueContacts: new FauxHistorique(appels, o.resume ?? RESUME),
  } as unknown as DepsMcp;
  return { deps, appels };
}

const lire = (deps: DepsMcp, args: Record<string, unknown>, tenant = T) =>
  outil('get_contact').executer(deps, tenant, args, null) as Promise<Record<string, any>>;

describe('get_contact : la fiche entière, par le numéro ou par l’identifiant (CSM, B10, livraison 7g-1)', () => {
  it('🔴 par l’identifiant : la fiche lue par son identifiant, dans l’espace du jeton, sans passer par un numéro', async () => {
    const { deps, appels } = monter();
    expect(await lire(deps, { contact_id: C })).toMatchObject({ id: C, phone: TEL, name: 'Camille' });
    expect(appels).toEqual([
      { quoi: 'getById', tenant: T, plus: C },
      { quoi: 'analyses', tenant: T, plus: [C] },
      { quoi: 'resume', tenant: T, plus: C },
    ]);
  });

  it('🔴 par le numéro, comme avant : la fiche cherchée au format de la fiche, puis les mêmes lectures', async () => {
    const { deps, appels } = monter();
    expect(await lire(deps, { phone: '06 12 34 56 78' })).toMatchObject({ id: C });
    expect(appels.map((a) => [a.quoi, a.tenant, a.plus])).toEqual([['findByPhone', T, TEL], ['analyses', T, [C]], ['resume', T, C]]);
  });

  it('🔴 relecture : ce que la fiche de la console montre, sous des clés anglaises (des contrats dès le déploiement)', async () => {
    const r = await lire(monter().deps, { contact_id: C });
    expect(r).toMatchObject({
      bsuid: 'FR.123456789',
      risk: { level: 'eleve', score: 82, reasons: ['silence_60j', 'non_lu', 'negatif'], since: '2026-11-30T02:00:00.000Z' },
      whatsapp_reachable: 'non',
    });
    for (const cle of ['risque', 'joignable', 'resume_perime', 'summary_stale', 'stale']) expect(r, cle).not.toHaveProperty(cle);
  });

  it('🔴 relecture : la péremption se range DANS last_analysis, à côté de l’analyse et de son résumé', async () => {
    const r = await lire(monter().deps, { contact_id: C });
    expect(r.last_analysis).toEqual({
      intent: 'suivi_commande', sentiment: 'negatif', satisfaction: 2, urgency: 8, resolved: false, topic: 'Colis en retard',
      handled_by: 'humain', action_suggestion: 'rappeler', analyzed_at: '2026-11-29T10:00:00.000Z',
      summary: 'Le client attend son colis.', stale: true, summary_stale: true,
    });
    // À jour : les deux valent false, elles ne disparaissent pas.
    const aJour = await lire(monter({ resume: { ...RESUME, perime: false, derniereAnalyse: { ...DERNIERE, perimee: false } } }).deps, { contact_id: C });
    expect(aJour.last_analysis).toMatchObject({ stale: false, summary_stale: false });
  });

  it('🔴 relecture : une nouvelle conversation après l’analyse, le fil du résumé resté clos : stale vrai, summary_stale faux', async () => {
    const r = await lire(monter({ resume: { ...RESUME, perime: false, derniereAnalyse: { ...DERNIERE, perimee: true } } }).deps, { contact_id: C });
    expect(r.last_analysis).toMatchObject({ stale: true, summary_stale: false });
  });

  it('🔴 relecture : une fiche analysée sans copie de l’analyse : last_analysis vaut null, donc aucune péremption nulle part', async () => {
    // La route du résumé voit une conversation analysée et périmée ; la fiche, elle, n'a pas de copie de l'analyse.
    const sansCopie: ResumeContact = { ...RESUME, perime: true, derniereAnalyse: null };
    const r = await lire(monter({ analyse: null, resume: sansCopie }).deps, { contact_id: C });
    expect(r.last_analysis).toBeNull();
    expect(JSON.stringify(r)).not.toMatch(/stale|perime/);
  });

  it('🔴 la route du résumé illisible : la fiche part quand même, l’analyse sans sa péremption (jamais un false qui dirait « à jour »)', async () => {
    const { deps, appels } = monter({ resume: 'panne' });
    const r = await lire(deps, { contact_id: C });
    expect(r).toMatchObject({ id: C, whatsapp_reachable: 'non', risk: { level: 'eleve' } });
    expect(r.last_analysis).toMatchObject({ intent: 'suivi_commande', summary: 'Le client attend son colis.' });
    expect(r.last_analysis).not.toHaveProperty('stale');
    expect(r.last_analysis).not.toHaveProperty('summary_stale');
    expect(appels.map((a) => a.quoi)).toContain('resume');
  });

  it('🔴 la joignabilité est le verdict du module partagé, jamais la valeur seule : une mesure de plus de 90 jours se lit inconnu', async () => {
    const il = (ms: number) => new Date(Date.now() - ms).toISOString();
    const cas: Array<[boolean | null, string | null, string]> = [
      [false, il(10 * JOUR_MS), 'non'],
      [false, il(PEREMPTION_WHATSAPP_MS + JOUR_MS), 'inconnu'],
      [true, il(JOUR_MS), 'oui'],
      [true, il(PEREMPTION_WHATSAPP_MS + JOUR_MS), 'inconnu'],
      // Une valeur sans date ne se périmerait jamais : inconnu, comme sur la fiche.
      [false, null, 'inconnu'],
      [null, null, 'inconnu'],
    ];
    for (const [valeur, le, attendu] of cas) {
      const r = await lire(monter({ fiche: { ...FICHE, whatsappJoignable: valeur, whatsappJoignableLe: le } }).deps, { contact_id: C });
      expect(r.whatsapp_reachable, `${String(valeur)} ${String(le)}`).toBe(attendu);
      expect(r.whatsapp_reachable).toBe(verdictWhatsApp(valeur, le === null ? null : new Date(le), new Date()));
    }
  });

  it('un risque jamais calculé vaut null ; un risque inconnu garde son score null et sa date', async () => {
    expect((await lire(monter({ fiche: { ...FICHE, risque: null } }).deps, { contact_id: C })).risk).toBeNull();
    const inconnu = { niveau: 'inconnu' as const, score: null, raisons: [], calculeLe: '2026-11-30T02:00:00.000Z' };
    expect((await lire(monter({ fiche: { ...FICHE, risque: inconnu } }).deps, { contact_id: C })).risk)
      .toEqual({ level: 'inconnu', score: null, reasons: [], since: '2026-11-30T02:00:00.000Z' });
    // Une fiche sans BSUID le dit par null, jamais par une clé absente.
    expect(await lire(monter({ fiche: { ...FICHE, bsuid: null } }).deps, { contact_id: C })).toHaveProperty('bsuid', null);
  });

  it('🔴 une désignation bancale est refusée avant toute lecture : ni l’un ni l’autre, les deux, un identifiant qui n’est pas un uuid', async () => {
    for (const args of [
      {}, { phone: TEL, contact_id: C }, { phone: null, contact_id: C }, { contact_id: 'pas-un-uuid' }, { contact_id: 42 },
      { contact_id: `${C}x` }, { phone: 'n importe quoi' }, { phone: 42 },
    ]) {
      const { deps, appels } = monter();
      await expect(lire(deps, args), JSON.stringify(args)).rejects.toMatchObject({ code: 'invalid_args' });
      expect(appels, JSON.stringify(args)).toEqual([]);
    }
  });

  it('🔴 relecture : un agent IA qui cloue le numéro (à null pour une fiche sans numéro) ne lit jamais la fiche d’un autre par un contact_id glissé', async () => {
    // Ce que fait l'exécuteur d'un agent qui a importé get_contact : les arguments du modèle, puis le numéro cloué à la
    // fiche de celui qui écrit, posé EN DERNIER, à `null` quand sa fiche n'a pas de numéro.
    const params = [{ name: 'phone', type: 'string' as const, source: 'contact' as const, contactPath: 'telephone' }];
    const injecte = { contact_id: C };
    for (const fiche of [{ telephone: null }, { telephone: TEL }]) {
      const args = completerArguments(params, injecte, { waId: '33699999999', contact: fiche });
      expect(args).toHaveProperty('phone', fiche.telephone);
      const { deps, appels } = monter();
      await expect(lire(deps, args), String(fiche.telephone)).rejects.toMatchObject({ code: 'invalid_args' });
      expect(appels).toEqual([]);
    }
  });

  it('🔴 une fiche d’un autre espace, ou inconnue, est refusée, et rien d’autre n’est lu', async () => {
    for (const [args, tenant] of [[{ contact_id: C }, AILLEURS], [{ phone: TEL }, AILLEURS], [{ contact_id: '22222222-2222-4222-8222-222222222222' }, T]] as const) {
      const { deps, appels } = monter();
      await expect(lire(deps, args, tenant)).rejects.toMatchObject({ code: 'not_found' });
      expect(appels.map((a) => [a.quoi, a.tenant])).toEqual([[('contact_id' in args ? 'getById' : 'findByPhone'), tenant]]);
    }
  });

  it('🔴 par le serveur, avec une clé mcp:read : la lecture se fait, dans l’espace de la clé', async () => {
    const { deps, appels } = monter();
    const serveur = {
      ...deps,
      offres: { offreDe: async () => ({ offre: 'pro', droits: { fonctions: new Set(['console']), limites: {} } }) },
      numero: { abonnement: async () => null, suiteDuPro: async () => null },
      application: { filiere: async () => 'api' },
      journal: async () => {},
    } as unknown as DepsMcp;
    const message = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_contact', arguments: { contact_id: C } } };
    const reponse = JSON.stringify(await traiterMessage(serveur, { tenantId: T, scopes: ['mcp:read'], personne: null, acces: 'k1' }, message));
    expect(reponse).toContain('summary_stale');
    expect(reponse).toContain('FR.123456789');
    expect(appels.map((a) => a.tenant)).toEqual([T, T, T]);
  });

  it('le schéma annonce contact_id (un uuid de 36 caractères) à côté du numéro, et n’exige plus le numéro', () => {
    const e = outil('get_contact').entree;
    expect(e.properties.contact_id).toMatchObject({ type: 'string', format: 'uuid', minLength: 36, maxLength: 36 });
    expect(e.properties.phone).toMatchObject({ type: 'string', minLength: 1, maxLength: 32 });
    expect(e.required ?? []).toEqual([]);
    expect(outil('get_contact')).toMatchObject({ scope: 'mcp:read', fonction: null, annotations: { readOnlyHint: true } });
    expect(outil('get_contact').exigePersonne).toBeUndefined();
  });

  it('sa description nomme chaque clé neuve, et chaque code de raison du risque', () => {
    const d = outil('get_contact').description;
    for (const morceau of ['contact_id', 'bsuid', 'risk', 'level', 'reasons', 'since', 'whatsapp_reachable', 'stale', 'summary_stale', '90 days']) {
      expect(d, morceau).toContain(morceau);
    }
    for (const r of RAISONS_RISQUE) expect(d, r).toContain(r);
  });

  it('🔴 décision : search_contacts garde sa vue, sans ces clés et sans la route du résumé (une lecture par fiche)', async () => {
    const { deps, appels } = monter();
    const r = await outil('search_contacts').executer(deps, T, { query: 'Camille' }, null) as { contacts: Array<Record<string, unknown>> };
    expect(r.contacts).toHaveLength(1);
    for (const cle of ['bsuid', 'risk', 'whatsapp_reachable']) expect(r.contacts[0], cle).not.toHaveProperty(cle);
    expect(r.contacts[0]?.last_analysis).not.toHaveProperty('stale');
    expect(r.contacts[0]?.last_analysis).not.toHaveProperty('summary_stale');
    expect(appels.map((a) => a.quoi)).toEqual(['query', 'analyses']);
  });
});

/** La checklist « Bien démarrer », comme le vrai dépôt (`PgDemarrageStore`) : une classe dont la méthode lit `this`. */
class FauxDemarrage {
  constructor(private readonly appels: Appel[], private readonly etatLu: EtatDemarrage) {}
  async etat(tenant: string): Promise<EtatDemarrage> {
    this.appels.push({ quoi: 'demarrage', tenant });
    return this.etatLu;
  }
}

describe('get_setup_state : « Bien démarrer », par le dépôt de la route (CSM, B10, livraison 7g-1)', () => {
  const SANS_NUMERO: EtatConnexion = { fourni: null, code: null, connecte: null, abonnement: null, inclusDansLePro: false };
  function depsMiseEnService(appels: Appel[], etat: EtatDemarrage): DepsMiseEnService {
    return {
      offre: { vue: async () => ({ offre: 'pro', fonctions: [] }) },
      numero: { etat: async () => SANS_NUMERO },
      agentIa: {
        gestion: {
          agents: { listToutes: async () => [] },
          creditIa: { etat: async () => ({ acces: 'ok', illimite: false, soldeMicroEur: 1_000_000, consommationDuMoisMicroEur: 0, plafondMicroEur: null, agence: null }) },
          etatPourLint: async () => null,
        },
        repondeur: {
          reglages: {
            get: async () => ({
              mbaEnabled: false, repondeurMode: 'equipe', repondeurAgentId: null, repondeurWorkflowId: null, repondeurAdresseId: null,
              repondeurDelaiScenarioS: 86_400,
            }),
          },
        },
        creditWhatsapp: {
          surLaLigne: async () => false,
          vue: { solde: async () => 0, conditions: async () => ({ openBar: false }), lignes: async () => [], numeros: async () => [] },
          option: { offre: async () => 'pro', optionPrenable: async () => false, options: { vivante: async () => null }, numeroAvecCarte: async () => false },
        },
      },
      widgets: { gestion: { widgets: { lister: async () => [] } } },
      compte: { espace: { users: { getTenantName: async () => 'Espace' } } },
      demarrage: new FauxDemarrage(appels, etat),
      misesEnLigne: { store: { ouvertes: async () => [] } },
    };
  }

  it('🔴 la lecture est celle du dépôt de la checklist, appelée sur son objet, pour l’espace demandé, et lui seul', async () => {
    const appels: Appel[] = [];
    const etat: EtatDemarrage = { numero: true, outil: true, scenarioOuCampagne: false, agent: false, bulle: false };
    const e = await lireMiseEnService(depsMiseEnService(appels, etat), AILLEURS);
    expect(appels).toEqual([{ quoi: 'demarrage', tenant: AILLEURS }]);
    expect(e.bien_demarrer).toEqual({ numero: true, outil: true, scenario_ou_campagne: false, agent: false, bulle: false });
    expect(e.etape_suivante).toBe('connecter_numero');
  });

  it('sa description dit les cinq oui ou non, qu’ils ne changent pas l’étape suivante, et la cible du répondeur', () => {
    const d = outil('get_setup_state').description;
    for (const morceau of [
      'bien_demarrer', 'numero', 'outil', 'scenario_ou_campagne', 'agent', 'bulle', 'never changes etape_suivante',
      'agent_id', 'workflow_id', 'delai_heures', 'adresse_id',
    ]) {
      expect(d, morceau).toContain(morceau);
    }
  });
});

/** Le code de l'API sans ses commentaires : ce qui est câblé, pas ce qui en est dit. */
function sansCommentaires(source: string): string {
  return source.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('🔴 le câblage : la route et l’outil lisent le MÊME dépôt (`src/index.ts`)', () => {
  const index = sansCommentaires(readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8'));
  const mcp = index.slice(index.indexOf('      mcp: {'));

  it('« Bien démarrer » : un seul dépôt, celui de la route, passé entier au serveur MCP', () => {
    expect(index.match(/new PgDemarrageStore\(/g)).toHaveLength(1);
    expect(index).toMatch(/demarrage: \{ etat: \(tenant\) => demarrageStore\.etat\(tenant\) \},/);
    expect(mcp).toMatch(/\n\s+demarrage: demarrageStore,\n/);
  });

  it('la fiche, son résumé et les étiquettes : les dépôts de la route, passés entiers', () => {
    expect(index).toMatch(/\n\s+contactHistory: contactHistoryStore,\n/);
    expect(mcp).toMatch(/\n\s+historiqueContacts: contactHistoryStore,\n/);
    expect(mcp).toMatch(/\n\s+contacts: contactStore,\n/);
    expect(mcp).toMatch(/\n\s+referentielEtiquettes: tagStore,\n/);
  });
});

describe('la parité : les huit routes de la 7g-1 servies par leurs outils, sans reste', () => {
  it('🔴 chaque décision est celle de la livraison et de sa relecture', () => {
    expect({
      'DELETE /agents/:agentId/tools/:outilId': ADRESSES['DELETE /agents/:agentId/tools/:outilId'],
      'GET /settings': ADRESSES['GET /settings'],
      'POST /workflows/:id/blocs/:nodeId/modele': ADRESSES['POST /workflows/:id/blocs/:nodeId/modele'],
      'POST /agents/:agentId/knowledge/document': ADRESSES['POST /agents/:agentId/knowledge/document'],
      'POST /tags': ADRESSES['POST /tags'],
      'POST /contacts': ADRESSES['POST /contacts'],
      'GET /demarrage': ADRESSES['GET /demarrage'],
      'GET /contacts/:contactId/resume': ADRESSES['GET /contacts/:contactId/resume'],
    }).toEqual({
      'DELETE /agents/:agentId/tools/:outilId': { outils: ['delete_agent_action', 'update_agent_tool'] },
      'GET /settings': { outils: ['get_business_hours', 'get_setup_state', 'get_inbox_settings', 'get_optout_push', 'get_ai_disclosure', 'get_agent'] },
      'POST /workflows/:id/blocs/:nodeId/modele': { outils: ['create_template', 'update_scenario'] },
      'POST /agents/:agentId/knowledge/document': { outils: ['import_document_text'] },
      'POST /tags': { outils: ['create_tag', 'tag_contacts'] },
      'POST /contacts': { outils: ['create_contact'] },
      'GET /demarrage': { outils: ['get_setup_state'] },
      'GET /contacts/:contactId/resume': { outils: ['get_contact'] },
    });
  });

  it('🔴 le BSUID reste hors de create_contact, absent de la parité avec sa raison depuis la 8c-3 ; la déclaration d’une étiquette est comparée depuis la 8c-1', () => {
    expect(outil('create_contact').entree.properties).not.toHaveProperty('bsuid');
    expect(CHAMPS['POST /contacts']).toMatchObject({ absents: { bsuid: expect.stringContaining('remplacerait celui de la fiche') } });
    expect(CHAMPS['POST /tags']).toHaveProperty('schema');
  });
});
