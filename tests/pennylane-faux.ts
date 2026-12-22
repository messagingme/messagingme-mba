/**
 * PENNYLANE EN MÉMOIRE, au niveau des requêtes HTTP : le vrai client (`src/propositions/pennylane.ts`) parle à ce faux-là, donc
 * ce qui part vraiment est jugé. Ses règles sont celles mesurées sur la vraie API (2026-12-09 et 2026-12-22) : un devis ne
 * se réécrit que « pending », sa référence est unique, il ne se cherche que par client, et rien ne le supprime ; une ligne à
 * quantité nulle ou une description de plus de vingt mille caractères se refusent.
 */
type Json = Record<string, unknown>;
interface Section extends Json { id: number; rank: number; title: string; description: string }
interface Ligne extends Json { id: number; section_rank: number; label: string; quantity: number; raw_currency_unit_price: string }
export interface DevisFaux {
  id: number; numero: string; statut: string; archive: boolean; client: number; reference: string; entete: Json; sections: Section[]; lignes: Ligne[]; versions: number;
}

export const JETON = 'jeton-pennylane-invente';
const RACINE = 'https://app.pennylane.com/api/external/v2';

export class FauxPennylane {
  readonly clients: Array<{ id: number; name: string; reg_no: string | null; billing_address: Json }> = [];
  readonly devis: DevisFaux[] = [];
  /** Tout ce qui a été demandé, « POST /quotes ». */
  readonly appels: string[] = [];
  /** Un geste dont le travail se fait, mais dont la réponse n'arrive jamais. Sert une fois. */
  reponsePerdue: string | null = null;
  /** Un geste qui échoue, à chaque fois, avec ce statut ; 0 coupe le réseau. */
  panne: { geste: string; statut: number } | null = null;
  /** Appelé avant de répondre : de quoi faire arriver autre chose pendant l'appel. */
  pendant: ((geste: string) => Promise<void> | void) | null = null;
  /** Une réécriture qui ne change pas le client, sans le dire. */
  clientFige = false;
  private prochain = 20_000_000_000_001;

  private id(): number { this.prochain += 1; return this.prochain; }

  client(champs: Partial<{ name: string; reg_no: string | null }> = {}) {
    const c = { id: this.id(), name: 'Client', reg_no: null, billing_address: {}, ...champs };
    this.clients.push(c);
    return c;
  }

  montant(d: DevisFaux): number {
    return d.lignes.reduce((t, l) => t + Math.round(l.quantity * Number(l.raw_currency_unit_price) * 100 + 1e-7), 0) / 100;
  }

  private vue(d: DevisFaux): Json {
    return {
      id: d.id, quote_number: d.numero, status: d.statut, archived_at: d.archive ? '2027-01-10T09:00:00Z' : null, external_reference: d.reference,
      currency_amount_before_tax: this.montant(d).toFixed(2), customer: { id: d.client, url: 'x' },
      public_file_url: `https://app.pennylane.com/public/invoice/pdf?encrypted_id=${d.id}-${d.versions}`, ...d.entete,
    };
  }

  private ranger(lignes: Json[]): Ligne[] {
    return lignes.map((l) => ({ ...l, id: this.id() }) as Ligne);
  }

  readonly fetch: typeof fetch = async (entree, options = {}) => {
    const url = new URL(String(entree instanceof Request ? entree.url : entree));
    const methode = options.method ?? 'GET';
    if (url.pathname === '/public/invoice/pdf') {
      this.appels.push('GET pdf');
      if (new Headers(options.headers).has('authorization')) throw new Error('le jeton part avec le PDF');
      if (this.panne?.geste === 'GET pdf') return new Response('panne', { status: this.panne.statut });
      return new Response(`%PDF-1.7 ${url.searchParams.get('encrypted_id')}`, { headers: { 'content-type': 'application/pdf' } });
    }
    if (!url.href.startsWith(RACINE)) throw new Error(`adresse inattendue : ${url.href}`);
    const chemin = url.pathname.slice('/api/external/v2'.length);
    const geste = `${methode} ${chemin.replace(/\d+/g, ':id')}`;
    this.appels.push(geste);
    if (new Headers(options.headers).get('authorization') !== `Bearer ${JETON}`) return Response.json({ error: 'Access token is missing or invalid' }, { status: 401 });
    if (this.panne?.geste === geste) {
      if (this.panne.statut === 0) throw new TypeError('fetch failed');
      return Response.json({ error: 'panne simulée' }, { status: this.panne.statut });
    }
    const reponse = this.repondre(geste, chemin, url, options.body ? JSON.parse(String(options.body)) as Json : {});
    await this.pendant?.(geste);
    options.signal?.throwIfAborted();
    if (this.reponsePerdue === geste) { this.reponsePerdue = null; throw new TypeError('fetch failed'); }
    return reponse;
  };

  private repondre(geste: string, chemin: string, url: URL, corps: Json): Response {
    const [filtre] = JSON.parse(url.searchParams.get('filter') ?? '[]') as Array<{ field: string; operator: string; value: unknown }>;
    const liste = (items: Json[]) => {
      const taille = Number(url.searchParams.get('limit') ?? 20), debut = Number(url.searchParams.get('cursor') ?? 0), fin = debut + taille;
      return Response.json({ items: items.slice(debut, fin), has_more: items.length > fin, next_cursor: items.length > fin ? String(fin) : null });
    };
    const refuser = (statut: number, error: string) => Response.json({ error }, { status: statut });
    const ligneRefusee = (lignes: Json[]) => (lignes.some((l) => l['quantity'] === 0) ? refuser(422, 'Invoice lines quantity must be other than 0')
      : lignes.some((l) => String(l['description']).length > 20_000) ? refuser(422, 'Invoice lines description is too long (maximum is 20000 characters)') : null);
    const trouve = this.devis.find((d) => d.id === Number(/^\/quotes\/(\d+)/.exec(chemin)?.[1]));
    if (chemin.startsWith('/quotes/') && !trouve) return refuser(404, 'Couldn’t find Quote');
    switch (geste) {
      case 'GET /customers': {
        if (filtre && filtre.field !== 'reg_no') return refuser(400, `Field "${filtre.field}" is not allowed for filter.`);
        return liste(this.clients.filter((c) => !filtre || c.reg_no === filtre.value) as unknown as Json[]);
      }
      case 'POST /company_customers': return Response.json(this.client(corps as { name: string; reg_no: string }), { status: 201 });
      case 'GET /quotes': {
        if (filtre && !['id', 'customer_id', 'status'].includes(filtre.field)) return refuser(400, `Field "${filtre.field}" is not allowed for filter.`);
        return liste(this.devis.filter((d) => !filtre || d.client === Number(filtre.value)).map((d) => this.vue(d)));
      }
      case 'POST /quotes': {
        const { customer_id, external_reference, invoice_line_sections, invoice_lines, ...entete } = corps as Json & { invoice_line_sections: Json[]; invoice_lines: Json[] };
        if (!this.clients.some((c) => c.id === customer_id)) return refuser(422, 'customer_id');
        if (this.devis.some((d) => d.reference === external_reference)) return refuser(422, 'external_reference has already been taken');
        const refus = ligneRefusee(invoice_lines);
        if (refus) return refus;
        const d: DevisFaux = {
          id: this.id(), numero: `D-2027-${String(this.devis.length + 1).padStart(3, '0')}`, statut: 'pending', archive: false, versions: 1,
          client: Number(customer_id), reference: String(external_reference), entete, sections: invoice_line_sections.map((s) => ({ ...s, id: this.id() }) as Section), lignes: this.ranger(invoice_lines),
        };
        this.devis.push(d);
        return Response.json(this.vue(d), { status: 201 });
      }
      case 'GET /quotes/:id': return Response.json(this.vue(trouve!));
      case 'GET /quotes/:id/invoice_lines': return liste(trouve!.lignes);
      case 'GET /quotes/:id/invoice_line_sections': return liste(trouve!.sections);
      case 'PUT /quotes/:id': {
        const d = trouve!;
        if (d.statut !== 'pending') return refuser(422, 'the quote is not pending');
        const { customer_id, invoice_lines, invoice_line_sections, ...entete } = corps as Json & {
          invoice_lines: { delete: Array<{ id: number }>; create: Json[] }; invoice_line_sections: { update?: Section[]; create?: Json[]; delete?: Array<{ id: number }> };
        };
        const refus = ligneRefusee(invoice_lines.create);
        if (refus) return refus;
        const retirees = new Set(invoice_lines.delete.map((l) => l.id));
        d.sections = d.sections.filter((s) => !invoice_line_sections.delete?.some((x) => x.id === s.id))
          .map((s) => ({ ...s, ...invoice_line_sections.update?.find((x) => x.id === s.id) }));
        d.sections.push(...(invoice_line_sections.create ?? []).map((s) => ({ ...s, id: this.id() }) as Section));
        d.lignes = [...d.lignes.filter((l) => !retirees.has(l.id)), ...this.ranger(invoice_lines.create)];
        d.entete = { ...d.entete, ...entete };
        if (customer_id !== undefined && !this.clientFige) d.client = Number(customer_id);
        d.versions += 1;
        return Response.json(this.vue(d));
      }
      default: return refuser(404, `pas de route ${geste}`);
    }
  }
}
