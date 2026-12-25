import { baseDe, type Langue } from '../../web/lib/partage/langues';
import { LIGNES_AIDE, type CleEmail, type LigneAide, type ModeleEmail, type TexteEmail } from './catalogue';
import { AR } from './langues/ar';
import { DE } from './langues/de';
import { ES } from './langues/es';
import { ID } from './langues/id';
import { IT } from './langues/it';
import { PT } from './langues/pt';
import { TR } from './langues/tr';

/**
 * LES E-MAILS DU PRODUIT DANS LES LANGUES AJOUTÉES DEPUIS LE 2026-12-22. Le français et l'anglais restent au catalogue,
 * et `/ops` ne réécrit qu'eux : un texte réécrit là ne change donc pas les autres.
 *
 * 🔴 UN E-MAIL SANS TRADUCTION PART EN ANGLAIS, EN ENTIER (cadre, dates et désinscription compris) : ajouter un e-mail au
 * catalogue n'attend personne, et personne ne reçoit un message à moitié traduit.
 */
export interface TraductionEmail { readonly sujet: string; readonly corps: string; readonly bouton: string | null }

export interface TraductionsEmails {
  readonly emails: Readonly<Partial<Record<CleEmail, TraductionEmail>>>;
  /** `page` : la page du centre d'aide dans cette langue, quand la vitrine l'a ; absente, l'anglaise. */
  readonly aide: Readonly<Partial<Record<keyof typeof LIGNES_AIDE, { readonly libelle: string; readonly page?: string }>>>;
}

export const TRADUCTIONS: Readonly<Record<Exclude<Langue, 'fr' | 'en'>, TraductionsEmails>> = { es: ES, pt: PT, de: DE, it: IT, tr: TR, id: ID, ar: AR };

const CLES_AIDE = Object.keys(LIGNES_AIDE) as Array<keyof typeof LIGNES_AIDE>;

/** La ligne d'aide d'un modèle, dans la langue de la personne. */
export function ligneAide(l: LigneAide, langue: Langue): { libelle: string; url: string } {
  if (langue === 'fr' || langue === 'en') return { libelle: l.libelle[langue], url: l.page[langue] };
  const cle = CLES_AIDE.find((c) => LIGNES_AIDE[c] === l);
  const t = cle && TRADUCTIONS[langue].aide[cle];
  return { libelle: t?.libelle ?? l.libelle.en, url: t?.page ?? l.page.en };
}

/** Le lien d'un bouton : une page du centre d'aide se donne dans la langue de la personne, tout autre lien tel quel. */
function lienTraduit(lien: string, langue: Exclude<Langue, 'fr' | 'en'>): string {
  const cle = CLES_AIDE.find((c) => LIGNES_AIDE[c].page.en === lien);
  return (cle && TRADUCTIONS[langue].aide[cle]?.page) ?? lien;
}

/** Le texte d'origine d'un modèle pour une personne, et la langue dans laquelle l'e-mail entier part. */
export function texteDOrigine(m: ModeleEmail, langue: Langue): { langue: Langue; texte: TexteEmail } {
  if (langue === 'fr' || langue === 'en') return { langue, texte: m.textes[langue] };
  const t = TRADUCTIONS[langue].emails[m.cle as CleEmail];
  if (!t) return { langue: baseDe(langue), texte: m.textes.en };
  const bouton = m.textes.en.bouton;
  return {
    langue,
    texte: {
      sujet: t.sujet, corps: t.corps,
      bouton: bouton && t.bouton ? { libelle: t.bouton, lien: lienTraduit(bouton.lien, langue) } : null,
    },
  };
}
