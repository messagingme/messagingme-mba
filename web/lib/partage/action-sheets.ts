/**
 * L'action « Écrire dans Google Sheets » d'un bloc Action (intégration Google Sheets, tâche 5 du plan
 * `docs/superpowers/plans/2026-12-04-integration-google-sheets.md`), lue au même endroit par le moteur, la console et le
 * résumé de Claude.
 *
 * Une sous-action `actionKind: 'google_sheets'` nomme une Sheet choisie dans l'espace (`spreadsheetId`), un onglet, un mode,
 * la colonne de repérage (l'en-tête qui porte le téléphone), facultativement celle du nom de l'espace (une Sheet partagée
 * par plusieurs campus), puis une entrée par en-tête : un champ de la fiche, une valeur calculée, ou un texte fixe. Les
 * colonnes se retrouvent à l'écriture par le TEXTE de leur en-tête : le client peut déplacer ou ajouter des colonnes sans
 * toucher au scénario.
 */

/** `ajouter` : une ligne neuve à chaque passage ; `mettre_a_jour_ou_ajouter` : la ligne du contact, ou une neuve ;
 *  `mettre_a_jour` : la ligne du contact seulement, rien s'il n'en a pas. */
export const MODES_SHEETS = ['ajouter', 'mettre_a_jour_ou_ajouter', 'mettre_a_jour'] as const;
export type ModeSheets = (typeof MODES_SHEETS)[number];

/** Les valeurs que l'action calcule au passage du parcours. Le résumé est celui de la dernière analyse, s'il existe. */
export const VALEURS_CALCULEES = ['telephone', 'date_ecriture', 'resume', 'nom_espace'] as const;
export type ValeurCalculee = (typeof VALEURS_CALCULEES)[number];

export type SourceColonne =
  | { type: 'champ'; cle: string }
  | { type: 'calcul'; valeur: ValeurCalculee }
  | { type: 'texte'; valeur: string };

export interface ColonneSheets { entete: string; source: SourceColonne }

export interface ReglageSheets {
  spreadsheetId: string;
  /** Le nom de la Sheet, recopié par la console au choix : pour les résumés seulement, l'écriture vise l'identifiant. */
  spreadsheetNom: string | null;
  onglet: string;
  mode: ModeSheets;
  /** L'en-tête de la colonne qui porte le téléphone : requis pour retrouver la ligne d'un contact. */
  colonneTelephone: string;
  /** L'en-tête de la colonne qui porte le nom de l'espace, quand la Sheet sert plusieurs espaces ; sinon `null`. */
  colonneEspace: string | null;
  colonnes: ColonneSheets[];
}

/** Les bornes du réglage, la même lecture pour la console et le serveur. */
export const BORNES_SHEETS = { colonnesMax: 30, enteteMax: 200, ongletMax: 100, texteMax: 1000 } as const;
/** L'identifiant d'une Sheet (celui du sélecteur, la même borne que la table `google_sheets`). */
export const MOTIF_SPREADSHEET_ID = /^[A-Za-z0-9_-]{10,200}$/;

const texte = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function sourceDe(v: unknown): SourceColonne | null {
  const o = v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  if (!o) return null;
  if (o.type === 'champ') {
    const cle = texte(o.cle);
    return cle !== '' ? { type: 'champ', cle } : null;
  }
  if (o.type === 'calcul') {
    return (VALEURS_CALCULEES as readonly string[]).includes(String(o.valeur)) ? { type: 'calcul', valeur: o.valeur as ValeurCalculee } : null;
  }
  if (o.type === 'texte') {
    // Un texte fixe peut être vide (vider la cellule) : seule sa longueur est bornée.
    return typeof o.valeur === 'string' ? { type: 'texte', valeur: o.valeur.slice(0, BORNES_SHEETS.texteMax) } : null;
  }
  return null;
}

/**
 * Le réglage complet d'une sous-action, ou `null` : une action à moitié réglée ne fait rien (comme un bloc non configuré),
 * elle ne casse jamais un parcours en production. Une colonne mal formée est écartée ; un en-tête présent deux fois
 * garde sa première entrée.
 */
export function reglageSheets(sa: Record<string, unknown>): ReglageSheets | null {
  const spreadsheetId = texte(sa.spreadsheetId);
  const onglet = texte(sa.onglet).slice(0, BORNES_SHEETS.ongletMax);
  const mode = (MODES_SHEETS as readonly string[]).includes(String(sa.mode)) ? (sa.mode as ModeSheets) : 'mettre_a_jour_ou_ajouter';
  const colonneTelephone = texte(sa.colonneTelephone).slice(0, BORNES_SHEETS.enteteMax);
  const espace = texte(sa.colonneEspace).slice(0, BORNES_SHEETS.enteteMax);
  if (!MOTIF_SPREADSHEET_ID.test(spreadsheetId) || onglet === '' || colonneTelephone === '') return null;
  const vus = new Set<string>();
  const colonnes: ColonneSheets[] = [];
  for (const c of Array.isArray(sa.colonnes) ? sa.colonnes : []) {
    const o = c !== null && typeof c === 'object' && !Array.isArray(c) ? (c as Record<string, unknown>) : {};
    const entete = texte(o.entete).slice(0, BORNES_SHEETS.enteteMax);
    const source = sourceDe(o.source);
    if (entete === '' || source === null || vus.has(entete)) continue;
    vus.add(entete);
    colonnes.push({ entete, source });
    if (colonnes.length === BORNES_SHEETS.colonnesMax) break;
  }
  if (colonnes.length === 0) return null;
  const nom = texte(sa.spreadsheetNom).slice(0, 500);
  return { spreadsheetId, spreadsheetNom: nom === '' ? null : nom, onglet, mode, colonneTelephone, colonneEspace: espace === '' ? null : espace, colonnes };
}
