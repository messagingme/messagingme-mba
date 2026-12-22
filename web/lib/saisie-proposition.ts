import { CARTE, type Borne, type Carte, type ReglagesPage } from './partage/proposition';

/**
 * CE QU'ON TAPE DANS « PAGES DEVIS » (`/ops`), LU SANS JAMAIS DEVINER. Un champ garde le TEXTE tapé ; ce module en tire
 * `null` (vide, à remplir) ou `NaN` (illisible, ou hors des bornes). 🔴 Jamais un autre nombre à la place : « 1.100 » compris
 * comme 1,10 € partirait dans une proposition.
 */
export function lireNombre(saisie: string, { min, max, decimales }: Borne): number | null {
  // Une espace ne sépare que des milliers : « 12 50 » est une virgule oubliée, pas 1 250. Celle que le champ écrit lui-même
  // (U+202F) se retire toujours : « 1 000 » corrigé sur place en « 10 000 » la laisse mal placée.
  const s = saisie.trim().replace(/\u202f/g, '').replace(/(?<=\d)[ \u00a0](?=\d{3}(?!\d))/g, '').replace(',', '.');
  if (s === '') return null;
  const lu = /^(?:\d+\.?(\d*)|\.(\d+))$/.exec(s);
  if (!lu || (lu[1] ?? lu[2] ?? '').length > decimales) return Number.NaN;
  const n = Number(s);
  return n >= min && n <= max ? n : Number.NaN;
}

/** À la française dans les deux langues de la console : c'est ainsi que le client le lira. */
export const ecrireNombre = (n: number | null): string =>
  (n === null ? '' : n.toLocaleString('fr-FR', { maximumFractionDigits: 6 }));

export const enMicroEur = (euros: number | null): number | null => (euros === null ? null : Math.round(euros * 1_000_000));

/** Un champ illisible quelque part. À vérifier avant d'envoyer : `JSON.stringify` écrirait ce `NaN` comme « pas rempli ». */
export function illisible(x: unknown): boolean {
  return typeof x === 'object' && x !== null ? Object.values(x).some(illisible) : Number.isNaN(x);
}

/** Une carte se tape une ligne par point : ses lignes vides et ses espaces de trop ne partent pas. */
const pointsDe = (c: Carte): string[] => c.points.map((p) => p.trim()).filter((p) => p !== '');

/** L'API refuserait la page entière, sans dire quelle carte. */
export const carteTropLongue = (c: Carte): boolean => {
  const points = pointsDe(c);
  return points.length > CARTE.points || points.some((p) => p.length > CARTE.caracteres);
};

/** La mise en place se ramène ici et non à la saisie : une durée choisie trop courte par erreur, puis rétablie, la retrouve. */
export const aEnvoyer = (r: ReglagesPage): ReglagesPage => ({
  ...r,
  calendrier: { ...r.calendrier, miseEnPlace: Math.min(r.calendrier.miseEnPlace, r.calendrier.dureeTotale - 1) },
  miseEnPlace: { ...r.miseEnPlace, cartes: r.miseEnPlace.cartes.map((c) => ({ titre: c.titre.trim(), points: pointsDe(c) })) },
});

/** 🔴 Au hasard, et non « cas2 » : un identifiant déjà servi rendrait au nouveau cas ce que le client avait réglé sur l'ancien. */
export const idNeuf = (): string => crypto.randomUUID().replaceAll('-', '').slice(0, 24);

/** Le titre d'un document RSSI, tel que son fichier s'appelle : un départ, qu'on retouche dans la liste. */
export const titreDeFichier = (nom: string): string =>
  nom.normalize('NFC').replace(/\.pdf\s*$/i, '').replace(/[\s_]+/g, ' ').trim().slice(0, 160).trim() || 'Document';

const CLE_SAISIE = 'mba.saisieDevis';

/** Une page tapée et pas enregistrée. `version` : celle qu'on avait lue, pour que l'API refuse d'écraser un collègue. */
export interface SaisieEnCours {
  id: string;
  version: number;
  identite: { entreprise: string; nom: string; siren: string; site: string };
  reglages: ReglagesPage;
}

/**
 * La saisie en cours se garde dans l'onglet : une session qui expire ou un « Précédent » quittent le formulaire sans rien
 * demander, et une page se remplit en dix minutes. `null` l'oublie. Un champ illisible se retrouve vide, donc réclamé.
 */
export function garderSaisie(saisie: SaisieEnCours | null): void {
  try {
    if (saisie) sessionStorage.setItem(CLE_SAISIE, JSON.stringify(saisie));
    else sessionStorage.removeItem(CLE_SAISIE);
  } catch { /* stockage interdit ou plein : on perd le filet, pas la saisie à l'écran */ }
}

/** La saisie laissée sur cette page, si elle a encore la forme d'aujourd'hui. */
export function saisieGardee(id: string, format: ReglagesPage['format']): SaisieEnCours | null {
  try {
    const gardee = JSON.parse(sessionStorage.getItem(CLE_SAISIE) ?? 'null') as SaisieEnCours | null;
    return gardee?.id === id && gardee.reglages.format === format ? gardee : null;
  } catch {
    return null;
  }
}
