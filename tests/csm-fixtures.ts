import { randomUUID } from 'node:crypto';
import type { ReponseChat } from '../src/agent/llm/chat-client';
import type { DepsBudgetCsm } from '../src/csm/console/budget';
import type { AppelantCsm, ExecuteurOutilsCsm } from '../src/csm/console/executeur';
import { unPas, type DepsPasCsm, type IssueCsm } from '../src/csm/console/pas';
import { ESSAI_DANS_LA_CONSOLE } from '../src/csm/console/cibles';
import { mettreEnPause } from '../src/csm/console/fil';
import { OUTILS } from '../src/mcp/outils';
import { ARGS_DE_SEANCE, outilsDuCsmConsole } from '../src/csm/console/outils';
import type { ChangementSeance, EnveloppeCsmStore, LigneHistorique, SeanceCsm, SeanceCsmStore } from '../src/csm/console/seance-store.pg';

/**
 * Les doubles du CSM de la console (lot 4, livraison 4.2), partagés par les tests du pas et des routes : un magasin en
 * mémoire qui tient le bail comme la base (son jeton, son échéance, son prolongement à chaque écriture), une enveloppe
 * qui réserve sous le plafond, un faux modèle aux réponses préparées et un faux exécuteur d'outils.
 */
export const T = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';
export const U = '11111111-1111-4111-8111-111111111111';
/** L'agent que le faux `create_agent` crée (4.4 c : sa ligne s'entoure dans la liste des agents). */
export const AGENT_CREE = '2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d';
/** Le système que le faux `create_connector_system` déclare sans clé (4.4 f : le geste de la clé revient à la personne). */
export const SYSTEME_CREE = '6b7c8d9e-0f1a-4b2c-8d3e-4f5a6b7c8d9e';
/** Un appel du système, qui écrit (4.4 f : son essai revient à la personne, et son résultat au CSM). */
export const APPEL_QUI_ECRIT = '7c8d9e0f-1a2b-4c3d-9e4f-5a6b7c8d9e0f';

export class FauxSeances implements SeanceCsmStore {
  readonly lignes = new Map<string, SeanceCsm & { jeton: string | null; majLe: Date }>();
  constructor(private readonly maintenant: () => Date) {}
  /** L'horloge du faux est figée : chaque écriture avance d'une milliseconde, pour que « la plus récente » se décide. */
  private tic = 0;
  private maj(): Date { this.tic += 1; return new Date(this.maintenant().getTime() + this.tic); }
  private copie(s: SeanceCsm): SeanceCsm {
    return { ...structuredClone({ ...s, bailJusqua: null }), bailJusqua: s.bailJusqua };
  }
  async ouvrirOuReprendre(t: string, u: string): Promise<SeanceCsm> {
    const ouverte = [...this.lignes.values()].find((s) => s.tenantId === t && s.userId === u && s.ouverte);
    if (ouverte) return this.copie(ouverte);
    const s = { id: randomUUID(), tenantId: t, userId: u, ouverte: true, fil: [], fiche: null, pasDepuisMessage: 0, bailJusqua: null, jeton: null, majLe: this.maj() };
    this.lignes.set(s.id, s);
    return this.copie(s);
  }
  async lire(t: string, u: string, id: string): Promise<SeanceCsm | null> {
    const s = this.lignes.get(id);
    return s && s.tenantId === t && s.userId === u ? this.copie(s) : null;
  }
  async prendreBail(t: string, u: string, id: string, secondes: number): Promise<string | null> {
    const s = this.lignes.get(id);
    if (!s || s.tenantId !== t || s.userId !== u || !s.ouverte) return null;
    if (s.bailJusqua !== null && s.bailJusqua.getTime() > this.maintenant().getTime()) return null;
    s.jeton = randomUUID();
    s.bailJusqua = new Date(this.maintenant().getTime() + secondes * 1000);
    return s.jeton;
  }
  /** Le bail perdu après ce nombre d'écritures réussies (une autre copie l'a repris) ; `null` : jamais. */
  perdreLeBailApres: number | null = null;
  async ecrire(t: string, id: string, jeton: string, c: ChangementSeance, secondes: number): Promise<boolean> {
    const s = this.lignes.get(id);
    if (!s || s.tenantId !== t || s.jeton !== jeton || !s.ouverte) return false;
    if (this.perdreLeBailApres !== null) {
      if (this.perdreLeBailApres <= 0) return false;
      this.perdreLeBailApres -= 1;
    }
    s.fil = structuredClone(c.fil);
    if (c.fiche !== undefined) s.fiche = structuredClone(c.fiche);
    if (c.pasDepuisMessage !== undefined) s.pasDepuisMessage = c.pasDepuisMessage;
    s.bailJusqua = new Date(this.maintenant().getTime() + secondes * 1000);
    s.majLe = this.maj();
    return true;
  }
  async rendreBail(t: string, id: string, jeton: string): Promise<void> {
    const s = this.lignes.get(id);
    if (s && s.tenantId === t && s.jeton === jeton) { s.jeton = null; s.bailJusqua = null; }
  }
  async fermer(t: string, u: string, id: string): Promise<boolean> {
    const s = this.lignes.get(id);
    if (!s || s.tenantId !== t || s.userId !== u || !s.ouverte) return false;
    s.ouverte = false;
    s.majLe = this.maj();
    return true;
  }
  async historique(t: string, u: string, limite: number, avecTextes: boolean): Promise<LigneHistorique[]> {
    return [...this.lignes.values()]
      .filter((s) => s.tenantId === t && s.userId === u && s.fil.some((e) => e.role === 'client'))
      .sort((a, b) => b.majLe.getTime() - a.majLe.getTime())
      .slice(0, limite)
      .map((s) => ({
        id: s.id, ouverte: s.ouverte, majLe: s.majLe,
        premier: s.fil.find((e) => e.role === 'client')?.texte ?? '',
        textes: avecTextes
          ? s.fil.flatMap((e) => ((e.role === 'client' || e.role === 'csm') && e.texte ? [{ id: e.id, role: e.role, texte: e.texte }] : []))
          : [],
      }));
  }
  async rouvrir(t: string, u: string, id: string): Promise<SeanceCsm | null> {
    const cible = this.lignes.get(id);
    if (!cible || cible.tenantId !== t || cible.userId !== u) return null;
    for (const s of this.lignes.values()) {
      if (s.tenantId === t && s.userId === u && s.ouverte && s.id !== id) { s.ouverte = false; s.majLe = this.maj(); }
    }
    const pause = cible.ouverte ? null : mettreEnPause(cible.fil, this.maintenant().toISOString());
    if (pause !== null) { cible.fil = pause; cible.jeton = null; cible.bailJusqua = null; }
    cible.ouverte = true;
    cible.majLe = this.maj();
    return this.copie(cible);
  }
  async purgerInactives(): Promise<number> { return 0; }
}

export class FauxEnveloppes implements EnveloppeCsmStore {
  readonly depenses = new Map<string, number>();
  async depense(t: string): Promise<number> { return this.depenses.get(t) ?? 0; }
  async reserver(t: string, micro: number, plafond: number): Promise<boolean> {
    const d = this.depenses.get(t) ?? 0;
    if (!(plafond > 0) || d >= plafond) return false;
    this.depenses.set(t, d + micro);
    return true;
  }
  async ajouter(t: string, micro: number): Promise<void> { this.depenses.set(t, Math.max(0, (this.depenses.get(t) ?? 0) + micro)); }
}

export const reponse = (texte: string | null, appels: Array<{ nom: string; args?: unknown; id?: string; brut?: string }> = [], coutDollars = 0.01): ReponseChat => ({
  texte,
  appelsOutils: appels.map((a, i) => ({ id: a.id ?? `appel-${i}-${randomUUID().slice(0, 4)}`, nom: a.nom, argumentsJson: a.brut ?? JSON.stringify(a.args ?? {}) })),
  finish: appels.length > 0 ? 'tool_calls' : 'stop',
  usage: { tokensIn: 1000, tokensOut: 100, tokensCaches: 0, coutDollars },
  generationId: null,
});

/**
 * Un appel du modèle tel qu'il le fait depuis le socle (parité des deux CSM, lot 1) : un outil du socle ou de séance par
 * son nom, tout autre par `appeler_outil`, ses arguments dedans. Le fil, l'exécuteur et la carte d'accord voient le vrai
 * nom (`nomEffectif`).
 */
export function appel(nom: string, args: unknown = {}, id?: string): { nom: string; args: unknown; id?: string } {
  const direct = outilsDuCsmConsole().includes(nom) || Object.hasOwn(ARGS_DE_SEANCE, nom);
  return { nom: direct ? nom : 'appeler_outil', args: direct ? args : { nom, arguments: args }, ...(id === undefined ? {} : { id }) };
}

export function monter(o: { plafondEuros?: number; acces?: 'ok' | 'epuise' | 'plafond' | 'agence' } = {}) {
  let horloge = new Date('2026-12-09T10:00:00.000Z');
  const seances = new FauxSeances(() => horloge);
  const enveloppes = new FauxEnveloppes();
  const debits: Array<{ t: string; montant: number; note: string }> = [];
  let acces: 'ok' | 'epuise' | 'plafond' | 'agence' = o.acces ?? 'ok';
  const budget: DepsBudgetCsm = {
    enveloppes,
    plafondEuros: o.plafondEuros ?? 10,
    facturation: {
      acces: async () => acces,
      commissionPour: async () => 20,
      tauxEurParDollar: 1,
      debiter: async (t, montant, note) => { debits.push({ t, montant, note }); },
    },
  };
  const reponses: Array<ReponseChat | Error> = [];
  const appelsModele: Array<Parameters<DepsPasCsm['modele']['completer']>[0]> = [];
  const appelsOutils: Array<{ qui: AppelantCsm; nom: string; args: Record<string, unknown> }> = [];
  const outils: ExecuteurOutilsCsm = {
    lister: async () => [{ name: 'get_setup_state', description: 'lit l’espace', parameters: { type: 'object', properties: {} } }],
    // Le catalogue entier de `tools/list` (parité des deux CSM, lot 1) : chaque outil du serveur, son nom et sa description.
    catalogue: async () => OUTILS.map((o) => ({ name: o.nom, description: o.description, parameters: { type: 'object', properties: {} } })),
    appeler: async (qui, nom, args) => {
      appelsOutils.push({ qui, nom, args });
      if (nom === 'create_scenario') return { texte: '{"id":"s1"}', erreur: false, ecran: 'https://console.example/scenarios/s1' };
      // 4.4 c : un agent créé, son résultat relu (`valeur`) ; un réglage refusé.
      if (nom === 'create_agent') {
        return { texte: `{"agent":{"id":"${AGENT_CREE}"}}`, erreur: false, ecran: `https://console.example/agents?id=${AGENT_CREE}`, valeur: { agent: { id: AGENT_CREE } } };
      }
      if (nom === 'update_agent') return { texte: 'agent introuvable', erreur: true, ecran: null };
      // 4.4 f : un système déclaré sans clé (le geste de la clé revient à la personne) ; l'essai d'un appel qui écrit, refusé.
      if (nom === 'create_connector_system') {
        const valeur = { systeme: { id: SYSTEME_CREE, status: 'draft' }, cle: { a_coller: true, page: 'https://console.example/connecteurs', consigne: 'x' } };
        return { texte: JSON.stringify(valeur), erreur: false, ecran: null, valeur };
      }
      if (nom === 'test_connector_call') {
        return { texte: `un essai exécute l’appel pour de vrai : un appel POST, qui écrit chez le client, ${ESSAI_DANS_LA_CONSOLE} (page Connecteurs API)`, erreur: true, ecran: null };
      }
      return { texte: `{"outil":"${nom}"}`, erreur: false, ecran: null };
    },
    destination: async (tenantId, nom, args) => (nom === 'test_connector_system' ? `https://api.client.example/${String(args.path ?? '')}` : null),
    // Aucun objet nommé par défaut ; un test pose le sien sur `deps.outils`.
    nomActuel: async () => null,
    // Aucun abonnement payé par défaut : `subscribe_pro` part sans accord.
    changementDAbonnement: async () => null,
  };
  const journal: string[] = [];
  const deps: DepsPasCsm = {
    // La séance de la console : la personne est là (parité des deux CSM, lot 1) ; un test pose le suivi sur `deps`.
    politique: { mode: 'console' },
    seances, budget, outils, nomDuModele: 'anthropic/claude-sonnet-5.5', appUrl: 'https://console.example',
    // 4.6 a : sans page de réservation par défaut ; un test la pose sur `deps`.
    lienRendezVous: null,
    paroleDe: async () => null,
    deviseDe: async () => 'eur',
    maintenant: () => horloge,
    journaliser: (m) => { journal.push(m); },
    modele: {
      completer: async (input) => {
        appelsModele.push(input);
        const r = reponses.shift();
        if (r === undefined) throw new Error('aucune réponse préparée');
        if (r instanceof Error) throw r;
        return r;
      },
    },
  };
  return {
    deps, seances, enveloppes, debits, reponses, appelsModele, appelsOutils, journal,
    avancer: (ms: number) => { horloge = new Date(horloge.getTime() + ms); },
    poserAcces: (a: 'ok' | 'epuise' | 'plafond' | 'agence') => { acces = a; },
  };
}

export type Monte = ReturnType<typeof monter>;

export async function ouvrir(m: Monte): Promise<AppelantCsm> {
  const s = await m.seances.ouvrirOuReprendre(T, U);
  return { tenantId: T, userId: U, seanceId: s.id };
}

/** Les pas d'un tour, jusqu'à ce que la suite ne soit plus due ; rend la dernière issue. */
export async function tour(m: Monte, qui: AppelantCsm, max = 20): Promise<IssueCsm> {
  let issue: IssueCsm = { issue: 'ok', suite: true };
  for (let i = 0; i < max && issue.issue === 'ok' && issue.suite; i++) issue = await unPas(m.deps, qui);
  return issue;
}

export const filDe = async (m: Monte, qui: AppelantCsm) => (await m.seances.lire(qui.tenantId, qui.userId, qui.seanceId))!.fil;
