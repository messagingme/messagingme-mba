import { estAdresseDeVisiteur } from '../crm/identity';
import { normalizePhone } from '../crm/phone';

/**
 * LE REPÉRAGE DANS UNE SHEET (intégration Google Sheets, tâche 4 du plan `2026-12-04-integration-google-sheets.md`), des
 * fonctions PURES : les colonnes se retrouvent par le TEXTE de leur en-tête, relu à chaque écriture (le client déplace ou
 * ajoute des colonnes sans toucher au scénario), et la ligne d'un contact par son téléphone.
 *
 * 🔴 Un téléphone écrit à la main sous une autre forme retrouve sa ligne : « 06 12 34 56 78 », « +33 6 12 34 56 78 », le
 * nombre 33612345678, ou un 06 dont la Sheet a mangé le zéro (612345678), passent tous par `normalizePhone(…, 'FR')`,
 * comme le téléphone de la fiche.
 *
 * Un visiteur du site n'a pas de numéro : son identifiant s'écrit tel quel dans cette colonne, et c'est lui sa clé.
 */

/** Le texte d'une cellule lue en valeur brute : un nombre entier redevient ses chiffres, jamais une écriture scientifique. */
export function texteDeCellule(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return Number.isSafeInteger(v) ? v.toFixed(0) : String(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return '';
}

/**
 * Un téléphone de la Sheet en E.164 (l'identifiant d'un visiteur, tel quel), ou null. Des chiffres seuls que la France refuse
 * se relisent avec leur indicatif.
 */
export function telephoneDeCellule(v: unknown): string | null {
  const texte = texteDeCellule(v).trim();
  if (texte === '') return null;
  if (estAdresseDeVisiteur(texte)) return texte;
  const direct = normalizePhone(texte, 'FR').e164;
  if (direct) return direct;
  const chiffres = texte.replace(/[\s.\-()]/g, '');
  return /^\d{8,15}$/.test(chiffres) ? normalizePhone(`+${chiffres}`, 'FR').e164 ?? null : null;
}

/**
 * La position (0 : colonne A) de chaque en-tête voulu dans la première ligne, au texte exact, espaces de bord ignorés.
 * Un en-tête présent deux fois : sa première colonne. Un en-tête absent rend son nom : l'écriture échoue en le nommant.
 */
export function positionsDesEntetes(
  entetes: readonly string[], voulus: readonly string[],
): { ok: true; positions: Map<string, number> } | { ok: false; manquant: string } {
  const lus = entetes.map((e) => e.trim());
  const positions = new Map<string, number>();
  for (const voulu of voulus) {
    const i = lus.indexOf(voulu.trim());
    if (i < 0) return { ok: false, manquant: voulu };
    positions.set(voulu, i);
  }
  return { ok: true, positions };
}

/**
 * La ligne d'un contact (1 : la ligne des en-têtes, jamais rendue) : la première dont le téléphone est le sien, et, quand
 * la Sheet sert plusieurs espaces, dont la colonne de l'espace porte son nom. `doublons` compte les autres lignes qui
 * répondent aussi : une seule est mise à jour, et le journal le dit.
 */
export function trouverLigne(
  colonneTelephone: readonly unknown[], colonneEspace: readonly unknown[] | null, telephone: string, espace: string | null,
): { ligne: number; doublons: number } | null {
  const cible = telephoneDeCellule(telephone);
  if (cible === null) return null;
  const nomEspace = espace?.trim() ?? null;
  let premiere: number | null = null;
  let doublons = 0;
  for (let i = 1; i < colonneTelephone.length; i++) {
    if (telephoneDeCellule(colonneTelephone[i]) !== cible) continue;
    if (colonneEspace !== null && nomEspace !== null && texteDeCellule(colonneEspace[i]).trim() !== nomEspace) continue;
    if (premiere === null) premiere = i + 1;
    else doublons += 1;
  }
  return premiere === null ? null : { ligne: premiere, doublons };
}
