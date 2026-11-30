import type { DepotWebhooksAuOui } from '../src/mise-en-ligne/envois';
import type { WebhookInput, WebhookRow } from '../src/webhook-entrant/modele';
import { LimiteOffreError } from '../src/offres/refus';
import { T } from './mise-en-ligne-fixtures';

/**
 * UN FAUX DÉPÔT DES WEBHOOKS ENTRANTS (B10, livraison 7a), pour le oui et les outils : une CLASSE dont les méthodes lisent
 * `this`, comme `PgWebhookStore`, pour qu'un câblage qui les détacherait casse ici. Il porte les règles du vrai que ces
 * tests observent : l'espace, le scénario du Builder, la campagne vivante qui interdit la suppression, la limite
 * d'automations d'un webhook allumé avec un scénario.
 */
// Des lettres dans chaque identifiant : un identifiant de chiffres seuls est le même en majuscules, et un test de casse
// n'y prouverait rien.
export const WH = 'aaaaaaaa-1111-4111-8111-111111111111';
export const SCN = 'bbbbbbbb-2222-4222-8222-222222222222';
export const SCN2 = 'cccccccc-3333-4333-8333-333333333333';

export const WEBHOOK: WebhookRow = {
  id: WH, name: 'Formulaire du site', enabled: true, code: 'codesecret123', hasSecret: false,
  mapping: [{ chemin: 'client.tel', cible: 'sys:phone' }, { chemin: 'client.nom', cible: 'sys:name' }],
  createContact: true, optIn: true, workflowId: null, startNodeId: null, cooldownSeconds: null,
  lastPayload: { client: { tel: '+33612345678', nom: 'Paul' } }, lastReceivedAt: '2026-11-30T08:00:00.000Z', contactsCreated: 4,
  createdAt: '2026-11-01T10:00:00.000Z',
};

export class FauxDepotWebhooks implements DepotWebhooksAuOui {
  readonly appels: string[] = [];
  readonly lignes = new Map<string, WebhookRow>([[WH, { ...WEBHOOK }]]);
  readonly scenarios = new Map<string, { nom: string; publie: boolean }>([[SCN, { nom: 'Bienvenue', publie: true }], [SCN2, { nom: 'Relance', publie: false }]]);
  campagne: string | null = null;
  /** Une coupure juste après l'écriture d'un réglage ou la suppression, une fois. */
  panne = false;
  /** Une coupure juste avant l'écriture d'un réglage, la suppression ou le retrait du secret, une fois : rien n'est écrit. */
  panneAvant = false;
  /** La limite d'automations de l'offre est atteinte. */
  limite = false;
  /**
   * Une écriture concurrente, glissée après la n-ième lecture d'un webhook (`get`) ou la n-ième lecture de sa campagne : ce
   * qu'un autre appel aurait écrit entre le jugement et l'écriture.
   */
  apresLecture: ((n: number) => void) | null = null;
  apresCampagne: ((n: number) => void) | null = null;
  private lectures = 0;
  private lecturesCampagne = 0;
  private espace(t: string): boolean { return t === T; }
  async list(t: string) { return this.espace(t) ? [...this.lignes.values()].map((l) => ({ ...l })) : []; }
  async get(t: string, id: string) {
    const l = this.espace(t) ? this.lignes.get(id) : undefined;
    const copie = l ? { ...l } : null;
    this.apresLecture?.(++this.lectures);
    return copie;
  }
  async create(t: string, input: WebhookInput) {
    this.appels.push('create');
    if (input.workflowId !== null && !this.scenarios.has(input.workflowId)) return { kind: 'scenario_inconnu' as const };
    const id = '44444444-4444-4444-8444-444444444444';
    this.lignes.set(id, { ...WEBHOOK, ...input, id, code: 'codeneuf456', hasSecret: false, lastPayload: null, lastReceivedAt: null, contactsCreated: 0 });
    return { kind: 'cree' as const, id, code: 'codeneuf456' };
  }
  async update(t: string, id: string, input: WebhookInput) {
    const l = this.espace(t) ? this.lignes.get(id) : undefined;
    if (!l) return { kind: 'introuvable' as const };
    if (input.workflowId !== null && !this.scenarios.has(input.workflowId)) return { kind: 'scenario_inconnu' as const };
    if (this.panneAvant) { this.panneAvant = false; throw new Error('coupure avant l’écriture'); }
    if (this.limite && input.enabled && input.workflowId !== null) throw new LimiteOffreError(t, 'automations', 1);
    this.appels.push(`update ${input.workflowId ?? 'sans'} ${input.enabled ? 'allume' : 'eteint'}`);
    this.lignes.set(id, { ...l, ...input });
    if (this.panne) { this.panne = false; throw new Error('coupure après l’écriture'); }
    return { kind: 'modifie' as const };
  }
  async remove(t: string, id: string) {
    if (!this.espace(t) || !this.lignes.has(id)) return { kind: 'introuvable' as const };
    if (this.campagne !== null) return { kind: 'campagne_vivante' as const, campagne: this.campagne };
    if (this.panneAvant) { this.panneAvant = false; throw new Error('coupure avant la suppression'); }
    this.appels.push('remove');
    this.lignes.delete(id);
    if (this.panne) { this.panne = false; throw new Error('coupure après la suppression'); }
    return { kind: 'supprime' as const };
  }
  async rotateSecret(t: string, id: string) {
    const l = this.espace(t) ? this.lignes.get(id) : undefined;
    if (!l) return null;
    this.appels.push('rotateSecret');
    l.hasSecret = true;
    return 'whk_neuf';
  }
  async clearSecret(t: string, id: string) {
    const l = this.espace(t) ? this.lignes.get(id) : undefined;
    if (!l) return false;
    if (this.panneAvant) { this.panneAvant = false; throw new Error('coupure avant le retrait'); }
    this.appels.push('clearSecret');
    l.hasSecret = false;
    if (this.panne) { this.panne = false; throw new Error('coupure après le retrait'); }
    return true;
  }
  async forgetPayload(t: string, id: string) {
    const l = this.espace(t) ? this.lignes.get(id) : undefined;
    if (!l) return false;
    this.appels.push('forgetPayload');
    l.lastPayload = null;
    return true;
  }
  async campagneRattachee(t: string, id: string) {
    const c = this.espace(t) && this.lignes.has(id) ? this.campagne : null;
    this.apresCampagne?.(++this.lecturesCampagne);
    return c;
  }
  async scenarioBranchable(t: string, id: string) {
    const s = this.espace(t) ? this.scenarios.get(id) : undefined;
    return s ? { id, ...s } : null;
  }
}
