import { randomUUID } from 'node:crypto';
import { journaliser } from '../lib/journal';
import type { MagasinObjets } from '../lib/magasin-objets';
import { DOCUMENT_RSSI_MAX, LOGO_MAX } from '../../web/lib/partage/proposition';
import { chercherLogo, typeLogo, type Logo } from './logo';
import type { DocumentRssi, LogoRange, MagasinPropositions, PageProposition } from './store.pg';

/**
 * LES FICHIERS DES PAGES DE PROPOSITION : le logo de chacune, et les documents RSSI, communs à toutes. Leurs octets vivent au
 * stockage objet. 🔴 On dépose, puis on range, et l'ancien fichier ne s'efface qu'ensuite : jamais une page ne désigne un
 * fichier absent. Un fichier que plus rien ne désigne ne gêne personne : il se journalise.
 */
export interface FichiersDesPagesDeps {
  store: MagasinPropositions;
  /** `null` : le stockage n'est pas réglé (`OBJETS_*`). */
  objets: MagasinObjets | null;
  chercher?: typeof chercherLogo;
}

/** Quelqu'un attend devant l'écran. */
const RECHERCHE_MS = 25_000;

type Refus<K extends string> = { issue: K };
type Stockage = Refus<'stockage_absent' | 'stockage_en_panne'>;
type Suite<T, K extends string = 'inconnue'> = Promise<({ issue: 'ok' } & T) | Stockage | Refus<K>>;

/** Ce que l'écran et la page du client savent d'un logo : qu'il a changé, jamais où il est rangé. */
export const marqueDuLogo = (logo: LogoRange | null): string | null => logo && logo.cle.slice(logo.cle.lastIndexOf('/') + 1);

export class FichiersDesPages {
  constructor(private readonly deps: FichiersDesPagesDeps) {}

  /** Cherche le logo sur le site, et le range à la place du précédent. Introuvable, le précédent reste. */
  async trouverLogo(id: string, site: string): Suite<{ page: PageProposition }, 'inconnue' | 'aucun_logo'> {
    if (!await this.deps.store.lire(id)) return { issue: 'inconnue' };
    const logo = await (this.deps.chercher ?? chercherLogo)(site, AbortSignal.timeout(RECHERCHE_MS));
    return logo ? this.rangerLogo(id, logo) : { issue: 'aucun_logo' };
  }

  async deposerLogo(id: string, octets: Buffer | null): Suite<{ page: PageProposition }, 'inconnue' | 'pas_une_image' | 'logo_trop_lourd'> {
    const type = octets && typeLogo(octets);
    if (!type) return { issue: 'pas_une_image' };
    return octets.length > LOGO_MAX ? { issue: 'logo_trop_lourd' } : this.rangerLogo(id, { octets, type });
  }

  /** `null` : la page n'a plus de logo. */
  rangerLogo(id: string, logo: Logo | null): Suite<{ page: PageProposition }> {
    const fichier = logo && { ...logo, cle: `propositions/logos/${randomUUID()}` };
    return this.ranger(fichier, () => this.deps.store.rangerLogo(id, fichier && { cle: fichier.cle, type: fichier.type }));
  }

  async logo(id: string): Suite<{ octets: Buffer; type: string }> {
    const logo = (await this.deps.store.lire(id))?.logo;
    if (!logo) return { issue: 'inconnue' };
    const lu = await this.lire(logo.cle);
    return lu.issue === 'ok' ? { ...lu, type: logo.type } : lu;
  }

  ajouterDocument(champs: Pick<DocumentRssi, 'titre' | 'groupe'>, octets: Buffer | null, par: string): Suite<{ document: DocumentRssi }, 'inconnue' | 'pas_un_pdf' | 'document_trop_lourd'> {
    return this.avecPdf(octets, (pdf) => this.ranger(pdf, async () => (
      { document: await this.deps.store.ajouterDocument({ ...champs, cle: pdf.cle, octets: pdf.octets.length }, par), ancienne: null }
    )));
  }

  /** `octets` absent : son fichier reste. */
  modifierDocument(
    id: string, champs: Partial<Pick<DocumentRssi, 'titre' | 'groupe'>>, octets: Buffer | null | undefined, par: string,
  ): Suite<{ document: DocumentRssi }, 'inconnue' | 'pas_un_pdf' | 'document_trop_lourd'> {
    if (octets === undefined) return this.ranger(null, () => this.deps.store.modifierDocument(id, champs, par));
    return this.avecPdf(octets, (pdf) => this.ranger(pdf, () => this.deps.store.modifierDocument(id, { ...champs, cle: pdf.cle, octets: pdf.octets.length }, par)));
  }

  retirerDocument(id: string): Suite<unknown> {
    return this.ranger(null, async () => {
      const ancienne = await this.deps.store.retirerDocument(id);
      return ancienne === null ? null : { ancienne };
    });
  }

  async document(id: string): Suite<{ octets: Buffer }> {
    const range = (await this.deps.store.documents()).find((d) => d.id === id);
    return range ? this.lire(range.cle) : { issue: 'inconnue' };
  }

  private async avecPdf<T>(octets: Buffer | null, suite: (pdf: { cle: string; octets: Buffer; type: string }) => Suite<T>): Suite<T, 'inconnue' | 'pas_un_pdf' | 'document_trop_lourd'> {
    if (octets?.toString('latin1', 0, 5) !== '%PDF-') return { issue: 'pas_un_pdf' };
    if (octets.length > DOCUMENT_RSSI_MAX) return { issue: 'document_trop_lourd' };
    return suite({ cle: `propositions/documents/${randomUUID()}.pdf`, octets, type: 'application/pdf' });
  }

  /** `dansLaBase` rend `null` quand il n'y a rien à cet identifiant, sinon la clé du fichier qu'il ne désigne plus. */
  private async ranger<T extends { ancienne: string | null }>(
    fichier: { cle: string; octets: Buffer; type: string } | null, dansLaBase: () => Promise<T | null>,
  ): Suite<T> {
    const { objets } = this.deps;
    if (!objets) return { issue: 'stockage_absent' };
    const effacer = (cle: string) => objets.effacer(cle).catch((err: unknown) => journaliser('warn', 'proposition_fichier_orphelin', { cle, err }));
    try {
      if (fichier) await objets.deposer(fichier.cle, fichier.octets, fichier.type);
    } catch (err) {
      journaliser('error', 'proposition_stockage', { geste: 'deposer', err });
      return { issue: 'stockage_en_panne' };
    }
    let range: T | null = null;
    try {
      range = await dansLaBase();
    } finally {
      if (!range && fichier) await effacer(fichier.cle);
    }
    if (!range) return { issue: 'inconnue' };
    if (range.ancienne !== null) await effacer(range.ancienne);
    return { issue: 'ok', ...range };
  }

  private async lire(cle: string): Suite<{ octets: Buffer }> {
    const { objets } = this.deps;
    if (!objets) return { issue: 'stockage_absent' };
    try {
      const octets = await objets.lireOctets(cle);
      return octets ? { issue: 'ok', octets } : { issue: 'inconnue' };
    } catch (err) {
      journaliser('error', 'proposition_stockage', { geste: 'lire', err });
      return { issue: 'stockage_en_panne' };
    }
  }
}
