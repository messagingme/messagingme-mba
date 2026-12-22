import { z } from 'zod';
import { lireOctetsBornes } from '../lib/corps-borne';
import type { EntrepriseAnnuaire } from './annuaire';
import { PanneExterne, envoyer, lireCorps } from './appel-externe';
import type { ContenuDevis } from './devis';

/**
 * PENNYLANE, NOTRE COMPTABILITÉ (API v2). Ce qu'on y a mesuré, et qui dicte ce client (2026-12-09 et 2026-12-22) : un devis ne
 * se supprime pas et ne se réécrit que « pending » ; sa référence est unique ; il ne se cherche que par client, jamais par
 * référence ; une ligne se remplace en supprimant l'ancienne, une section se modifie ; une quantité nulle se refuse.
 * 🔴 Le jeton ouvre toute la comptabilité : il ne part que vers l'API, jamais avec le PDF, jamais dans une erreur.
 */
const API = 'https://app.pennylane.com/api/external/v2';
const PDF_MAX = 20 * 1024 * 1024;
/** Une description plus longue ferait refuser tout le devis. Nos cartes, à leurs bornes, la dépassent. */
const DESCRIPTION_MAX = 20_000;

/** Un devis se réécrit tant qu'il est en attente. Passé son échéance, Pennylane le met elle-même en « expiré ». */
export type StatutDevis = 'en_attente' | 'accepte' | 'facture' | 'refuse' | 'expire' | 'archive';
const STATUTS = { pending: 'en_attente', accepted: 'accepte', invoiced: 'facture', denied: 'refuse', expired: 'expire' } as const;

export interface DevisPennylane {
  id: string;
  numero: string;
  statut: StatutDevis;
  /** Hors taxes, comme la comptabilité l'a compté. */
  montantMicroEur: number;
  pdf: string | null;
}

const unClient = z.object({ id: z.number().int(), reg_no: z.string().nullish() });
const unDevis = z.object({
  // 🔴 Un état inconnu est une panne, jamais une supposition : on créerait un second devis à côté d'un devis accepté.
  id: z.number().int(), quote_number: z.string().min(1), status: z.enum(['pending', 'accepted', 'invoiced', 'denied', 'expired']), archived_at: z.string().nullish(),
  currency_amount_before_tax: z.string().regex(/^-?\d+(\.\d+)?$/), public_file_url: z.string().nullish(), customer: z.object({ id: z.number().int() }).nullish(),
});
const uneReference = z.object({ id: z.number().int(), external_reference: z.string().nullish() });
const uneLigne = z.object({ id: z.number().int() });
const uneSection = z.object({ id: z.number().int(), rank: z.number().int() });

/** 🔴 Archivé ou non, un devis accepté ou facturé engage : lu « archivé », il passerait pour mort, et un second naîtrait à côté. */
const statutDe = (d: z.infer<typeof unDevis>): StatutDevis =>
  (d.archived_at && d.status !== 'accepted' && d.status !== 'invoiced' ? 'archive' : STATUTS[d.status]);

const lire = (d: z.infer<typeof unDevis>): DevisPennylane => ({
  id: String(d.id), numero: d.quote_number, statut: statutDe(d),
  montantMicroEur: Math.round(Number(d.currency_amount_before_tax) * 100) * 10_000, pdf: d.public_file_url ?? null,
});

/** Six décimales au plus, en chiffres : `String(1e-6)` écrirait « 1e-6 ». */
const enEuros = (microEur: number) => (microEur / 1e6).toFixed(6).replace(/\.?0+$/, '');

const enTete = (client: string, c: ContenuDevis) => ({
  customer_id: Number(client), date: c.date, deadline: c.echeance, language: 'fr_FR',
  pdf_invoice_subject: c.sujet, pdf_description: c.description,
  // Le texte libre s'imprime en haut, sous l'en-tête ; la mention spéciale en bas, avant la signature.
  special_mention: c.basDePage, pdf_invoice_free_text: '',
});
const lesLignes = (c: ContenuDevis) => c.lignes.map((l) => ({
  section_rank: l.section, label: l.libelle, description: l.description.slice(0, DESCRIPTION_MAX), quantity: l.quantite, unit: l.unite,
  raw_currency_unit_price: enEuros(l.prixUnitaireMicroEur), vat_rate: 'FR_200',
}));
const uneSectionDe = (s: ContenuDevis['sections'][number]) => ({ rank: s.rang, title: s.titre, description: s.description });

export class Pennylane {
  constructor(private readonly jeton: string, private readonly transport: typeof fetch = fetch) {}

  private async appel<T>(methode: 'GET' | 'POST' | 'PUT', chemin: string, schema: z.ZodType<T>, signal: AbortSignal, corps?: unknown): Promise<T> {
    // Le geste sans ses paramètres : un filtre porte le SIREN d'un prospect.
    const geste = `Pennylane ${methode} ${chemin.split('?')[0]}`;
    const r = await envoyer(geste, this.transport, API + chemin, {
      method: methode, signal,
      headers: { authorization: `Bearer ${this.jeton}`, accept: 'application/json', ...(corps === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
    });
    return lireCorps(geste, r, schema);
  }

  private async tous<T>(chemin: string, un: z.ZodType<T>, signal: AbortSignal, filtre?: { champ: string; valeur: string | number }): Promise<T[]> {
    const page = z.object({ items: z.array(un), has_more: z.boolean(), next_cursor: z.string().nullish() });
    const parametres = new URLSearchParams({ limit: '100' });
    if (filtre) parametres.set('filter', JSON.stringify([{ field: filtre.champ, operator: 'eq', value: filtre.valeur }]));
    const items: T[] = [];
    for (;;) {
      const lue = await this.appel('GET', `${chemin}?${parametres}`, page, signal);
      items.push(...lue.items);
      if (!lue.has_more || !lue.next_cursor) return items;
      parametres.set('cursor', lue.next_cursor);
    }
  }

  /** Le plus ancien si plusieurs portent ce SIREN : toujours le même, pour retrouver le même devis. */
  async clientParSiren(siren: string, signal: AbortSignal): Promise<string | null> {
    const ids = (await this.tous('/customers', unClient, signal, { champ: 'reg_no', valeur: siren })).filter((c) => c.reg_no === siren).map((c) => c.id);
    return ids.length > 0 ? String(Math.min(...ids)) : null;
  }

  async creerClient(e: EntrepriseAnnuaire, signal: AbortSignal): Promise<string> {
    const cree = await this.appel('POST', '/company_customers', unClient, signal, {
      name: e.nom, reg_no: e.siren, billing_address: { address: e.adresse, postal_code: e.codePostal, city: e.ville, country_alpha2: 'FR' },
    });
    return String(cree.id);
  }

  /** `null` : ce devis n'existe plus. */
  async lireDevis(id: string, signal: AbortSignal): Promise<DevisPennylane | null> {
    try {
      return lire(await this.appel('GET', `/quotes/${id}`, unDevis, signal));
    } catch (err) {
      if (err instanceof PanneExterne && err.statut === 404) return null;
      throw err;
    }
  }

  async devisParReference(client: string, reference: string, signal: AbortSignal): Promise<DevisPennylane | null> {
    const devis = await this.tous('/quotes', uneReference, signal, { champ: 'customer_id', valeur: Number(client) });
    const trouve = devis.find((d) => d.external_reference === reference);
    return trouve ? this.lireDevis(String(trouve.id), signal) : null;
  }

  async creerDevis(client: string, reference: string, contenu: ContenuDevis, signal: AbortSignal): Promise<DevisPennylane> {
    return lire(await this.appel('POST', '/quotes', unDevis, signal, {
      ...enTete(client, contenu), external_reference: reference, invoice_line_sections: contenu.sections.map(uneSectionDe), invoice_lines: lesLignes(contenu),
    }));
  }

  /**
   * Le même devis, au même numéro : toutes ses lignes remplacées, ses sections remises à celles d'ici. `avantDEcrire` : appelé
   * une fois tout lu, juste avant l'écriture ; un échec d'avant n'a rien changé chez Pennylane.
   */
  async reecrireDevis(id: string, client: string, contenu: ContenuDevis, signal: AbortSignal, avantDEcrire?: () => Promise<void>): Promise<DevisPennylane> {
    const [sections, lignes] = [await this.tous(`/quotes/${id}/invoice_line_sections`, uneSection, signal), await this.tous(`/quotes/${id}/invoice_lines`, uneLigne, signal)];
    const idDuRang = new Map(sections.map((s) => [s.rank, s.id]));
    const enTrop = sections.filter((s) => !contenu.sections.some((x) => x.rang === s.rank));
    await avantDEcrire?.();
    const ecrit = await this.appel('PUT', `/quotes/${id}`, unDevis, signal, {
      ...enTete(client, contenu),
      invoice_line_sections: {
        update: contenu.sections.filter((s) => idDuRang.has(s.rang)).map((s) => ({ id: idDuRang.get(s.rang), title: s.titre, description: s.description })),
        create: contenu.sections.filter((s) => !idDuRang.has(s.rang)).map(uneSectionDe),
        delete: enTrop.map(({ id: section }) => ({ id: section })),
      },
      invoice_lines: { delete: lignes.map(({ id: ligne }) => ({ id: ligne })), create: lesLignes(contenu) },
    });
    // Un SIREN corrigé dans `/ops` change le client : un devis resté au nom de l'ancien ne doit pas passer pour à jour.
    if (String(ecrit.customer?.id) !== client) throw new PanneExterne('Pennylane PUT /quotes : le client du devis n’a pas suivi');
    return lire(ecrit);
  }

  async pdf({ pdf }: Pick<DevisPennylane, 'pdf'>, signal: AbortSignal): Promise<Buffer> {
    const geste = 'Pennylane, PDF du devis';
    const url = pdf !== null && URL.canParse(pdf) ? new URL(pdf) : null;
    if (url?.protocol !== 'https:' || !url.hostname.endsWith('.pennylane.com')) throw new PanneExterne(`${geste} : adresse inattendue`);
    const r = await envoyer(geste, this.transport, url.href, { signal });
    const { octets } = r.ok ? await lireOctetsBornes(r, PDF_MAX) : { octets: null };
    // Une page d'erreur servie avec un 200 ne se donne pas à un client pour son devis.
    if (!octets?.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new PanneExterne(`${geste} : ${r.status}, pas un PDF`, r.status);
    return octets;
  }
}
