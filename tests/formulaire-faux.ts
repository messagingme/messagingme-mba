import type { FlowRow } from '../src/flow/store.pg';
import type { MetaFlowClient } from '../src/meta/flows';
import { fieldsOfScreens } from '../src/meta/flow-json';
import type { DepsFormulairesMcp } from '../src/mcp/outils-formulaires';
import { T } from './mise-en-ligne-fixtures';

/**
 * DES FAUX DE L'ÉCRAN FORMULAIRES (B10, livraison 7c), pour les outils et le oui : un dépôt dont les méthodes lisent
 * `this`, comme `PgFlowStore`, pour qu'un câblage qui les détacherait casse ici ; un client Meta qui note chaque appel et
 * peut refuser le suivant ; la persistance, qui écrit dans le même dépôt. Des identifiants de Meta : des chiffres.
 */
export const FD = '1111111111111111';
export const FP = '2222222222222222';
export const IMAGE = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk';
const DATE = '2026-11-30T10:00:00.000Z';

/** Un brouillon de deux écrans : un titre, deux questions rangées, une case de consentement, une question conditionnelle. */
export function brouillon(over: Partial<FlowRow> = {}): FlowRow {
  const screens: FlowRow['screens'] = [
    {
      title: 'Vos infos',
      elements: [
        { kind: 'heading', text: 'Bienvenue' },
        { kind: 'field', label: 'Prénom', type: 'text', required: true, key: 'prenom' },
        { kind: 'field', label: 'Formule', type: 'dropdown', required: false, options: ['Solo', 'Famille'], key: 'formule' },
        { kind: 'field', label: 'Enfants', type: 'number', required: false, key: 'enfants', visibleIf: { fieldKey: 'formule', op: 'eq', value: 'Famille' } },
      ],
    },
    { title: 'Accord', cta: 'Valider', elements: [{ kind: 'field', label: 'Offres', type: 'optin', required: false, key: 'offres' }] },
  ];
  return {
    id: FD, tenantId: T, name: 'Inscription', status: 'DRAFT', fields: fieldsOfScreens(screens ?? []), screens, ref: 'ref-1',
    mapping: { prenom: 'first_name', formule: 'formule', enfants: 'enfants', offres: 'whatsapp_optin' }, cta: 'Envoyer mes réponses',
    createdAt: DATE, updatedAt: DATE,
    ...over,
  };
}

export class FauxFormulaires {
  readonly appels: string[] = [];
  readonly lignes = new Map<string, FlowRow>([[FD, brouillon()], [FP, brouillon({ id: FP, name: 'Avis', status: 'PUBLISHED', ref: 'ref-2' })]]);
  /** Les scénarios qui envoient chaque formulaire, pour `scenariosQuiEnvoient`. */
  scenarios: string[] = [];
  private espace(t: string): boolean { return t === T; }
  async list(t: string) { return this.espace(t) ? [...this.lignes.values()].map((l) => structuredClone(l)) : []; }
  /** Par notre identifiant, ou par celui de Meta, comme le vrai. */
  async getById(id: string, t: string) {
    const l = this.espace(t) ? [...this.lignes.values()].find((x) => x.id === id || x.metaId === id) : undefined;
    return l ? structuredClone(l) : null;
  }
  async belongsTo(id: string, t: string) { return this.espace(t) && this.lignes.has(id); }
  async markPublished(id: string, t: string) {
    const l = this.espace(t) ? this.lignes.get(id) : undefined;
    if (!l) return false;
    this.appels.push(`markPublished ${id}`);
    l.status = 'PUBLISHED';
    return true;
  }
  async remove(id: string, t: string) {
    if (!this.espace(t) || !this.lignes.has(id)) return false;
    this.appels.push(`remove ${id}`);
    this.lignes.delete(id);
    return true;
  }
  async alignFromMeta(id: string, t: string, patch: { name: string; status: 'DRAFT' | 'PUBLISHED' }) {
    const l = this.espace(t) ? this.lignes.get(id) : undefined;
    if (!l || (l.name === patch.name && l.status === patch.status)) return false;
    this.appels.push(`alignFromMeta ${id}`);
    Object.assign(l, patch);
    return true;
  }
  async poserMetaId(id: string, t: string, metaId: string) {
    const l = this.espace(t) ? this.lignes.get(id) : undefined;
    if (!l || (l.metaId !== undefined && l.metaId !== metaId)) return false;
    l.metaId = metaId;
    return true;
  }
  async scenariosQuiEnvoient(t: string, id: string) { return this.espace(t) && this.lignes.has(id) ? [...this.scenarios] : []; }
}

/** Le client Meta d'un espace : chaque appel noté ; `refus` lève au prochain appel, à sa place. */
export class FauxMetaFormulaires {
  readonly appels: string[] = [];
  /** Ce que chaque mise à jour d'un brouillon a envoyé chez Meta. */
  readonly envoyes: Array<{ name: string; screens: unknown; ref: string; cta?: string }> = [];
  refus: Error | null = null;
  /** Le refus de la prochaine publication, le brouillon déjà créé. */
  refusDePublier: Error | null = null;
  /** Ce que chaque création a envoyé chez Meta. */
  readonly crees: Array<{ name: string; screens: Array<{ title?: string }> }> = [];
  /** Ce que Meta liste au rafraîchissement. */
  distants: Array<{ id: string; name: string; status: string }> = [];
  private n = 0;
  private appel(nom: string): void {
    if (this.refus) { const e = this.refus; this.refus = null; throw e; }
    this.appels.push(nom);
  }
  async create(_waba: string, input: { name: string; screens: Array<{ title?: string }> }) { this.appel(`create ${input.name}`); this.crees.push(structuredClone(input)); this.n += 1; return { id: `900000000000000${this.n}`, status: 'DRAFT' }; }
  async updateDraft(id: string, input: { name: string; screens: unknown; ref: string; cta?: string }) {
    this.appel(`updateDraft ${id}`);
    this.envoyes.push(structuredClone(input));
  }
  /** Ce que chaque envoi d'un Flow JSON écrit à la main a porté chez Meta, texte compris. */
  readonly textes: Array<{ id: string; texte: string }> = [];
  /** Le Flow JSON que Meta rend à la lecture. */
  jsonGarde: unknown = { version: '7.2', screens: [{ id: 'ACCUEIL', layout: { type: 'SingleColumnLayout', children: [] } }] };
  async createRaw(_waba: string, name: string, texte: string) {
    this.appel(`createRaw ${name}`); this.n += 1;
    const id = `900000000000000${this.n}`;
    this.textes.push({ id, texte });
    return { id, status: 'DRAFT' };
  }
  async updateDraftRaw(id: string, texte: string) { this.appel(`updateDraftRaw ${id}`); this.textes.push({ id, texte }); }
  async flowJson(id: string) { this.appel(`flowJson ${id}`); return structuredClone(this.jsonGarde); }
  async publish(id: string) {
    if (this.refusDePublier) { const e = this.refusDePublier; this.refusDePublier = null; throw e; }
    this.appel(`publish ${id}`);
  }
  async delete(id: string) { this.appel(`delete ${id}`); }
  async deprecate(id: string) { this.appel(`deprecate ${id}`); }
  async list() { this.appel('list'); return this.distants.map((d) => ({ ...d, categories: [] })); }
  async sortiesDuFormulaire(id: string) { this.appel(`sorties ${id}`); return [{ cle: 'avis', libelle: 'Votre avis' }]; }
}

export function monterFormulaires() {
  const flows = new FauxFormulaires();
  const meta = new FauxMetaFormulaires();
  /** Les messages interactifs de l'agent de Meta qui ouvrent un formulaire ; `panne` : la vérification échoue. */
  const mba = { messages: [] as string[], panne: false };
  const deps: DepsFormulairesMcp = {
    meta: { flowClientForTenant: async () => meta as unknown as MetaFlowClient },
    repo: { getTenantWabaId: async (t: string) => (t === T ? 'waba-1' : null) },
    flows,
    persistance: {
      create: async (input) => {
        flows.lignes.set(input.id, {
          id: input.id, tenantId: input.tenantId, name: input.name, status: 'DRAFT', fields: fieldsOfScreens(input.screens), screens: input.screens,
          ref: input.ref, mapping: input.mapping, cta: input.cta ?? null, createdAt: DATE, updatedAt: DATE,
        });
      },
      update: async (input) => {
        const l = flows.lignes.get(input.id);
        if (!l) return false;
        Object.assign(l, { name: input.name, screens: input.screens, fields: fieldsOfScreens(input.screens), mapping: input.mapping, cta: input.cta ?? null });
        return true;
      },
    },
    champs: { list: async () => [{ key: 'whatsapp_optin', label: 'Opt-in WhatsApp', type: 'boolean' }] },
    insertExternalFlow: async (_t, f) => {
      flows.lignes.set(f.id, { id: f.id, tenantId: T, name: f.name, status: f.status, fields: [], screens: null, ref: null, mapping: null, cta: null, createdAt: DATE, updatedAt: DATE });
      return true;
    },
    messagesInteractifsDuFormulaire: async () => {
      if (mba.panne) throw new Error('Meta injoignable');
      return [...mba.messages];
    },
  };
  return { deps, flows, meta, mba };
}
