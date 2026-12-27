import type { EmailAccount, EmailAccountUpdate, EmailTemplate, EmailTemplateInput, EmailTemplateUpdate } from '../src/email/types';
import { T } from './mise-en-ligne-fixtures';
import type { DepsGmail } from '../src/email/gmail';
import type { RevocationGmail } from '../src/http/email';

const SANS_GMAIL = 'aucune boîte Gmail dans ce test';
/**
 * L'envoi Gmail d'une suite qui n'a que des boîtes SMTP (la dépendance est requise par `EmailAccountResolver`) : s'il est
 * appelé, c'est une erreur du test, et il le dit au lieu de cacher l'hypothèse.
 */
export const gmailInutilise: DepsGmail = {
  jetons: { jetonAcces: async () => { throw new Error(SANS_GMAIL); }, oublier: () => {} },
  http: { requete: async () => { throw new Error(SANS_GMAIL); } },
  marquerAccesRetire: async () => { throw new Error(SANS_GMAIL); },
};
/** La révocation Gmail d'une suite qui n'a que des boîtes SMTP : appelée, c'est une erreur du test. */
export const revocationGmailInutilisee: RevocationGmail = {
  revoquer: async () => { throw new Error(SANS_GMAIL); },
  usages: async () => { throw new Error(SANS_GMAIL); },
};

/**
 * DES FAUX DÉPÔTS DE L'E-MAIL (B10, livraison 7b), pour le oui et les outils : des CLASSES dont les méthodes lisent `this`,
 * comme `PgEmailAccountStore` et `PgEmailTemplateStore`, pour qu'un câblage qui les détacherait casse ici. Des identifiants
 * à lettres : un identifiant de chiffres seuls est le même en majuscules, et un test de casse n'y prouverait rien.
 */
export const BX = 'dddddddd-1111-4111-8111-111111111111';
export const MD = 'eeeeeeee-2222-4222-8222-222222222222';

export const BOITE: EmailAccount = {
  id: BX, tenantId: T, fournisseur: 'smtp', accesRetireLe: null, label: 'Support', host: 'smtp.exemple.fr', port: 587, secure: false, username: 'support@exemple.fr',
  fromAddress: 'support@exemple.fr', fromName: 'Support', replyTo: null, reponsesDansInbox: false, verifiedAt: null, createdAt: '2026-11-01T10:00:00.000Z',
};
export const MODELE: EmailTemplate = {
  id: MD, tenantId: T, name: 'Bienvenue', format: 'basic', subject: 'Bienvenue {{prenom}}', body: 'Merci de votre inscription.',
  createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z',
};

const definis = <O extends object>(o: O): Partial<O> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<O>;

export class FauxComptesEmail {
  readonly appels: string[] = [];
  readonly lignes = new Map<string, EmailAccount>([[BX, { ...BOITE }]]);
  /** Les scénarios publiés qui envoient par la boîte, pour `scenariosQuiEnvoient`. */
  scenarios: string[] = [];
  /** Une coupure juste après la suppression, une fois. */
  panne = false;
  /** Une coupure juste avant la suppression, une fois : rien n'est supprimé. */
  panneAvant = false;
  private espace(t: string): boolean { return t === T; }
  async list(t: string) { return this.espace(t) ? [...this.lignes.values()].map((l) => ({ ...l })) : []; }
  async getById(t: string, id: string) { const l = this.espace(t) ? this.lignes.get(id) : undefined; return l ? { ...l } : null; }
  async getDecrypted(t: string, id: string) { const l = this.espace(t) ? this.lignes.get(id) : undefined; return l ? { ...l, password: 'mot-de-passe-faux' } : null; }
  async update(t: string, id: string, patch: EmailAccountUpdate) {
    const l = this.espace(t) ? this.lignes.get(id) : undefined;
    if (!l) return null;
    this.appels.push(`update ${Object.keys(definis(patch)).sort().join(',')}`);
    const { password: _p, ...reste } = definis(patch);
    Object.assign(l, reste);
    return { ...l };
  }
  async softDelete(t: string, id: string) {
    if (!this.espace(t) || !this.lignes.has(id)) return false;
    if (this.panneAvant) { this.panneAvant = false; throw new Error('coupure avant la suppression'); }
    this.appels.push('softDelete');
    this.lignes.delete(id);
    if (this.panne) { this.panne = false; throw new Error('coupure après la suppression'); }
    return true;
  }
  async langueDe() { return 'fr' as const; }
  async markVerified(t: string, id: string) {
    const l = this.espace(t) ? this.lignes.get(id) : undefined;
    if (l) l.verifiedAt = '2026-11-30T10:00:00.000Z';
  }
  async scenariosQuiEnvoient(t: string, id: string) { return this.espace(t) && this.lignes.has(id) ? [...this.scenarios] : []; }
}

export class FauxModelesEmail {
  readonly appels: string[] = [];
  readonly lignes = new Map<string, EmailTemplate>([[MD, { ...MODELE }]]);
  scenarios: string[] = [];
  /** Une coupure juste après l'écriture ou la suppression, une fois. */
  panne = false;
  /** Une coupure juste avant l'écriture, une fois : rien n'est écrit. */
  panneAvant = false;
  /** Le nom pris entre-temps par un autre modèle, une fois : l'index unique refuse l'écriture (23505). */
  doublon = false;
  /** Une écriture concurrente, glissée après la n-ième lecture des scénarios (celle d'un relevé). */
  apresScenarios: ((n: number) => void) | null = null;
  private lecturesScenarios = 0;
  private espace(t: string): boolean { return t === T; }
  async list(t: string) { return this.espace(t) ? [...this.lignes.values()].map((l) => ({ ...l })) : []; }
  async getById(t: string, id: string) { const l = this.espace(t) ? this.lignes.get(id) : undefined; return l ? { ...l } : null; }
  async create(t: string, input: EmailTemplateInput) {
    this.appels.push('create');
    const id = 'ffffffff-3333-4333-8333-333333333333';
    const m: EmailTemplate = { ...input, id, tenantId: t, createdAt: '2026-11-30T10:00:00.000Z', updatedAt: '2026-11-30T10:00:00.000Z' };
    this.lignes.set(id, m);
    return { ...m };
  }
  async update(t: string, id: string, patch: EmailTemplateUpdate) {
    const l = this.espace(t) ? this.lignes.get(id) : undefined;
    if (!l) return null;
    if (this.panneAvant) { this.panneAvant = false; throw new Error('coupure avant l’écriture'); }
    if (this.doublon) { this.doublon = false; throw Object.assign(new Error('duplicate key value'), { code: '23505' }); }
    this.appels.push(`update ${Object.keys(definis(patch)).sort().join(',')}`);
    Object.assign(l, definis(patch));
    if (this.panne) { this.panne = false; throw new Error('coupure après l’écriture'); }
    return { ...l };
  }
  async softDelete(t: string, id: string) {
    if (!this.espace(t) || !this.lignes.has(id)) return false;
    this.appels.push('softDelete');
    this.lignes.delete(id);
    if (this.panne) { this.panne = false; throw new Error('coupure après la suppression'); }
    return true;
  }
  async scenariosQuiEnvoient(t: string, id: string) {
    const s = this.espace(t) && this.lignes.has(id) ? [...this.scenarios] : [];
    this.apresScenarios?.(++this.lecturesScenarios);
    return s;
  }
}

/** Le résolveur : un envoi par une boîte qui existe, un échec quand le serveur refuse, le cache invalidé noté. */
export class FauxResolveurEmail {
  readonly envois: string[] = [];
  readonly invalides: string[] = [];
  echec: Error | null = null;
  constructor(private readonly comptes: FauxComptesEmail) {}
  async prepareSend(t: string, id: string) {
    if (!(await this.comptes.getById(t, id))) return null;
    return async (m: { to: string }) => {
      if (this.echec) throw this.echec;
      this.envois.push(m.to);
    };
  }
  invalidate(id: string) { this.invalides.push(id); }
}
