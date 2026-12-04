/**
 * LIRE UN CORPS EN FORMULAIRE COMME UN JSON (`application/x-www-form-urlencoded`, décision de Julien du 2026-12-04).
 * WooCommerce (son appel d'essai à l'activation), l'extension CartFlows (le panier abandonné), Sellsy et Elementor
 * postent ainsi, et le mapping du webhook entrant lit des chemins (`client.tel`, `lignes[0].prix`, `litChemin`). Les
 * crochets se lisent à la façon de PHP, qui produit la plupart de ces corps (`http_build_query`) : `a[b]=1` donne
 * `{ a: { b: '1' } }`, `a[0]=1` et `a[]=1` une liste. Toutes les valeurs restent du texte, et une clé répétée garde sa
 * dernière valeur, comme en PHP.
 *
 * 🔴 UN TIERS QUELCONQUE ÉCRIT CES CLÉS. Une clé `__proto__`, `constructor` ou `prototype` est ignorée (pas de pollution
 * du prototype), une clé trop profonde aussi, et un indice qui laisserait un trou (`a[999999]=1`) ne crée pas de liste
 * creuse, que l'enregistrement du contenu reçu déroulerait en un million de `null` : sa valeur est ignorée, la liste
 * restant telle quelle (vide si rien d'autre ne la remplit). Un indice hors de l'ordre (`a[1]` avant `a[0]`) est ignoré
 * de la même façon : `http_build_query` les émet dans l'ordre. Rien ne lève : une clé illisible est ignorée, et la route
 * répond comme pour un mapping qui ne trouve rien.
 */

/** Le nombre de segments d'une clé au-delà duquel elle est ignorée (`a[b][c]…`). */
export const PROFONDEUR_MAX_FORMULAIRE = 8;

const CLES_INTERDITES = new Set(['__proto__', 'constructor', 'prototype']);

type Noeud = Record<string, unknown> | unknown[];

const estNoeud = (v: unknown): v is Noeud => typeof v === 'object' && v !== null;

/** `a[b][0][]` donne `['a', 'b', 0, '']` ; `null` pour une clé illisible ou trop profonde. */
function segmentsDe(cle: string): Array<string | number> | null {
  const m = /^([^[\]]+)((?:\[[^[\]]*\])*)$/.exec(cle);
  if (!m) return null;
  const segments: Array<string | number> = [m[1]!];
  for (const [, s] of m[2]!.matchAll(/\[([^[\]]*)\]/g)) segments.push(/^\d{1,6}$/.test(s!) ? Number(s) : s!);
  return segments.length > PROFONDEUR_MAX_FORMULAIRE ? null : segments;
}

/** Range `valeur` au bout de `chemin`, en créant les objets et les listes du chemin ; ignore ce qui contredit l'existant. */
function poser(racine: Record<string, unknown>, chemin: ReadonlyArray<string | number>, valeur: string): void {
  let courant: Noeud = racine;
  for (let i = 0; i < chemin.length; i++) {
    const segment = chemin[i]!;
    const suivant = chemin[i + 1];
    const dernier = i === chemin.length - 1;
    // Le conteneur à créer : une liste quand le segment suivant est un indice ou un ajout (`[]`), un objet sinon.
    const neuf = (): Noeud => (typeof suivant === 'number' || suivant === '' ? [] : {});
    if (Array.isArray(courant)) {
      if (typeof segment === 'string' && segment !== '') return;
      const index = segment === '' ? courant.length : (segment as number);
      if (index > courant.length) return;
      if (dernier) { courant[index] = valeur; return; }
      if (!estNoeud(courant[index])) courant[index] = neuf();
      courant = courant[index] as Noeud;
    } else {
      if (segment === '') return;
      const cle = String(segment);
      if (dernier) { courant[cle] = valeur; return; }
      if (!estNoeud(courant[cle])) courant[cle] = neuf();
      courant = courant[cle] as Noeud;
    }
  }
}

/** Le corps d'un formulaire, en objet que le mapping lit comme un JSON. Ne lève jamais. */
export function lireFormulaire(corps: string): Record<string, unknown> {
  const racine: Record<string, unknown> = {};
  for (const [cle, valeur] of new URLSearchParams(corps)) {
    const chemin = segmentsDe(cle);
    if (chemin === null || chemin.some((s) => typeof s === 'string' && CLES_INTERDITES.has(s))) continue;
    poser(racine, chemin, valeur);
  }
  return racine;
}
