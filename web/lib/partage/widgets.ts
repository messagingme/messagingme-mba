/**
 * Les bornes d'un widget WhatsApp, lues au même endroit par le serveur (`src/widgets/gestion.ts`, qui tranche) et par la
 * console (`web/components/WidgetFormulaire.tsx` et `web/app/widgets/page.tsx`, qui guident la saisie) : une borne
 * recopiée qui dérive fait promettre à l'écran ce que le serveur refuse.
 */

/** Le nom ne sert qu'au client, dans la liste : jamais montré au visiteur. */
export const MAX_NOM_WIDGET = 80;
/** La même borne que la phrase d'un lien de chaîne (`src/http/channels-me.ts`) : les deux vivent dans un `wa.me`. */
export const MAX_PHRASE_WIDGET = 300;
/** Le texte posé à côté de la bulle, dans une pastille de 240 pixels au plus (`src/widgets/script.ts`). */
export const MAX_LIBELLE_WIDGET = 60;
/** Le vert de WhatsApp, défaut de la colonne `couleur` (0200). */
export const COULEUR_PAR_DEFAUT = '#25d366';
/** Les quatre coins où la bulle se pose (la colonne `position`). */
export const POSITIONS_WIDGET = ['bas_droite', 'bas_gauche', 'haut_droite', 'haut_gauche'] as const;
export type PositionWidget = (typeof POSITIONS_WIDGET)[number];
/**
 * L'apparence standard d'une bulle (spec Business, 2026-10-27) : celle de toute offre sans `widget_personnalise` (la Free et
 * le Pro). Le serveur refuse hors offre une autre valeur et sert celle-ci ; la console grise l'apparence sur celle-ci.
 */
export const APPARENCE_STANDARD: {
  readonly couleur: string; readonly position: PositionWidget; readonly libelle: null; readonly avatarUrl: null;
} = { couleur: COULEUR_PAR_DEFAUT, position: 'bas_droite', libelle: null, avatarUrl: null };

/** Ce que la bulle ouvre (la colonne `ouvre`, 0379) : WhatsApp, ou le chat sur le site même. */
export const OUVERTURES_WIDGET = ['whatsapp', 'site'] as const;
export type OuvertureWidget = (typeof OUVERTURES_WIDGET)[number];

/** Le réglage du panneau du chat (la colonne `chat`, 0379). */
export interface ReglageDuChat {
  /** Le nom en tête du panneau. */
  nom: string | null;
  /** Le premier texte que le visiteur lit, avant tout message. */
  accueil: string | null;
  /** Des questions toutes faites, à toucher au lieu d'écrire. */
  phrases: string[];
  /** L'icône WhatsApp en haut du chat : le visiteur y continue la même conversation. Rien ne s'en voit tant qu'aucun numéro n'est relié. */
  whatsapp: boolean;
  /** L'adresse de la page « confidentialité » du site du client. */
  confidentialite: string | null;
}
export const MAX_NOM_CHAT = 40;
export const MAX_ACCUEIL_CHAT = 300;
export const MAX_PHRASES_CHAT = 3;
export const MAX_PHRASE_CHAT = 60;

const texteBorne = (v: unknown, max: number): string | null =>
  (typeof v === 'string' ? v.trim().slice(0, max).trim() : '') || null;

/** Une adresse qu'un navigateur ouvre : `javascript:` et `data:` s'exécuteraient au clic d'un visiteur. */
export function estAdresseWeb(v: string): boolean {
  if (!/^https?:\/\//i.test(v)) return false;
  try {
    return new URL(v).hostname !== '';
  } catch {
    return false;
  }
}

/** Le réglage relu de la base, où rien ne garantit sa forme : un champ qui ne se lit pas vaut son défaut, et rien n'échoue. */
export function lireReglageDuChat(v: unknown): ReglageDuChat {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  const lien = typeof o.confidentialite === 'string' ? o.confidentialite.trim() : '';
  return {
    nom: texteBorne(o.nom, MAX_NOM_CHAT),
    accueil: texteBorne(o.accueil, MAX_ACCUEIL_CHAT),
    phrases: (Array.isArray(o.phrases) ? o.phrases : [])
      .map((p) => texteBorne(p, MAX_PHRASE_CHAT)).filter((p): p is string => p !== null).slice(0, MAX_PHRASES_CHAT),
    whatsapp: o.whatsapp !== false,
    confidentialite: estAdresseWeb(lien) ? lien : null,
  };
}
