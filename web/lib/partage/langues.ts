/**
 * LES SEPT LANGUES DE LA CONSOLE ET DE NOS E-MAILS : une seule liste, lue par l'écran (`web/lib/locale.ts`), par l'API (la
 * langue d'une personne, `identities.langue`) et par les e-mails (`src/emails-produit/`). `pt` est le portugais du Brésil.
 * 🔴 En ajouter une demande une migration AVANT le code : les contraintes de la base portent la même liste (0368).
 */
export const LANGUES = ['fr', 'en', 'es', 'pt', 'de', 'it', 'tr'] as const;
export type Langue = (typeof LANGUES)[number];

export const estLangue = (v: unknown): v is Langue => (LANGUES as readonly unknown[]).includes(v);
/** Une langue lue d'un corps ou d'une colonne : le français à défaut, comme avant les sept. */
export const langueOuFrancais = (v: unknown): Langue => (estLangue(v) ? v : 'fr');
/** La langue de base d'un texte écrit en deux langues seulement : 🔴 l'ANGLAIS pour les cinq autres, jamais le français. */
export const baseDe = (l: Langue): 'fr' | 'en' => (l === 'fr' ? 'fr' : 'en');

/** Ce qui règle les dates, les nombres et les montants. */
export const BALISES: Readonly<Record<Langue, string>> = { fr: 'fr-FR', en: 'en-GB', es: 'es-ES', pt: 'pt-BR', de: 'de-DE', it: 'it-IT', tr: 'tr-TR' };
