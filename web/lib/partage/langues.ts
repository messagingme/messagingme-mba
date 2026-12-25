/**
 * LES LANGUES DE LA CONSOLE ET DE NOS E-MAILS : une seule liste, lue par l'écran (`web/lib/locale.ts`), par l'API (la
 * langue d'une personne, `identities.langue`) et par les e-mails (`src/emails-produit/`). `pt` est le portugais du Brésil.
 * 🔴 En ajouter une demande une migration AVANT le code : les contraintes de la base portent la même liste (0368, 0391).
 */
export const LANGUES = ['fr', 'en', 'es', 'pt', 'de', 'it', 'tr', 'id', 'ar'] as const;
export type Langue = (typeof LANGUES)[number];

export const estLangue = (v: unknown): v is Langue => (LANGUES as readonly unknown[]).includes(v);
/** Une langue lue d'un corps ou d'une colonne : le français à défaut, comme avant les sept. */
export const langueOuFrancais = (v: unknown): Langue => (estLangue(v) ? v : 'fr');
/** La langue de base d'un texte écrit en deux langues seulement : 🔴 l'ANGLAIS pour toutes les autres, jamais le français. */
export const baseDe = (l: Langue): 'fr' | 'en' => (l === 'fr' ? 'fr' : 'en');

/** Ce qui règle les dates, les nombres et les montants. L'arabe garde les chiffres 0 à 9, ceux de nos textes et des numéros de téléphone. */
export const BALISES: Readonly<Record<Langue, string>> = { fr: 'fr-FR', en: 'en-GB', es: 'es-ES', pt: 'pt-BR', de: 'de-DE', it: 'it-IT', tr: 'tr-TR', id: 'id-ID', ar: 'ar-AE-u-nu-latn' };

/**
 * 🔴 L'ARABE NE COUVRE QUE L'ARRIVÉE : l'inscription, la connexion, le tunnel du numéro et nos e-mails (décision de Julien,
 * 2026-12-25). Le reste de la console s'affiche en ANGLAIS, de gauche à droite (`ZoneLangue`, `web/lib/i18n.tsx`).
 */
export const estPartielle = (l: Langue): boolean => l === 'ar';

/** Le sens de lecture, pour un écran (`dir`) comme pour un e-mail. */
export const sensDe = (l: Langue): 'ltr' | 'rtl' => (l === 'ar' ? 'rtl' : 'ltr');

/**
 * LA LANGUE D'UN PAYS (code ISO à deux lettres), pour un navigateur qui ne parle aucune des nôtres. Un pays à plusieurs
 * langues dont le choix se discute (Suisse, Belgique, Canada) n'y est pas : il ouvre en anglais, comme tout pays absent. Les
 * Émirats, le Qatar, le Koweït et Bahreïn non plus : la plupart de leurs habitants n'y parlent pas arabe, un navigateur arabe si.
 */
const PAYS: Readonly<Record<Exclude<Langue, 'en'>, string>> = {
  fr: 'FR MC LU RE GP MQ GF YT NC PF PM WF BL MF MA DZ TN SN CI ML BF NE TG BJ GA CG CD GN MG CM CF TD DJ KM HT',
  es: 'ES AD MX AR CO CL PE VE EC GT CU BO DO HN PY SV NI CR PA UY PR GQ',
  pt: 'BR PT AO MZ CV GW ST TL',
  de: 'DE AT LI',
  it: 'IT SM VA',
  tr: 'TR',
  id: 'ID',
  ar: 'SA OM JO IQ EG LY SY YE PS SD',
};
export function langueDuPays(pays: string | null | undefined): Langue | null {
  const p = pays?.trim().toUpperCase();
  if (!p || p.length !== 2) return null;
  return (Object.keys(PAYS) as Array<keyof typeof PAYS>).find((l) => PAYS[l].split(' ').includes(p)) ?? null;
}

/**
 * LA LANGUE OÙ ÉCRIRE À UNE PERSONNE dont on connaît l'écran et le pays du numéro (Julien, 2026-12-23 : « le contacter dans
 * sa langue à lui »). L'anglais est le repli de l'écran autant qu'un choix : le pays tranche alors. Toute autre langue tient.
 */
export const langueOuEcrire = (ecran: Langue, pays: string | null): Langue => (ecran === 'en' ? langueDuPays(pays) ?? 'en' : ecran);
