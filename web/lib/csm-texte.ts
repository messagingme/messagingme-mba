/**
 * LE TEXTE DU CSM, DÉCOUPÉ POUR LE PANNEAU (lot 4 du CSM virtuel, livraison 4.3). Le modèle écrit en Markdown léger, et une
 * liste y commence souvent sans ligne vide avant elle (« Voici : » puis « - un agent IA ») : le découpage des fiches d'aide
 * (`blocsFiche`), qui ne coupe qu'aux lignes vides, en ferait un seul paragraphe. Ici, ligne à ligne :
 * - une puce (`- `, `* `, `• `) ou un numéro (`1. `, `1) `) ouvre ou prolonge une liste, même collée au texte ;
 * - une ligne en retrait sous un point le prolonge ;
 * - une ligne vide sépare deux blocs ; `#` à `###` font un titre ;
 * - les autres lignes forment un paragraphe, dont les retours à la ligne restent.
 * Le gras et le code se lisent ensuite par `segmentsFiche`. Jamais de HTML : le panneau rend du texte.
 */
export type BlocCsm =
  | { type: 'titre'; texte: string }
  | { type: 'puces'; items: string[] }
  | { type: 'numeros'; items: string[] }
  | { type: 'texte'; lignes: string[] };

const TITRE = /^#{1,3}\s+(.+)$/;
const PUCE = /^[-*•]\s+(.+)$/;
const NUMERO = /^\d{1,3}[.)]\s+(.+)$/;

export function blocsDuCsm(texte: string): BlocCsm[] {
  const blocs: BlocCsm[] = [];
  // Le bloc en cours de remplissage ; une ligne vide ou un titre le ferme.
  let ouvert: BlocCsm | null = null;
  for (const brute of texte.replace(/\r\n?/g, '\n').split('\n')) {
    const ligne = brute.trim();
    if (ligne === '') {
      ouvert = null;
      continue;
    }
    const titre = TITRE.exec(ligne);
    if (titre) {
      blocs.push({ type: 'titre', texte: titre[1]! });
      ouvert = null;
      continue;
    }
    const puce = PUCE.exec(ligne);
    const numero = puce ? null : NUMERO.exec(ligne);
    if (puce || numero) {
      const item = (puce ?? numero)![1]!;
      if (ouvert !== null && ((puce && ouvert.type === 'puces') || (numero && ouvert.type === 'numeros'))) {
        (ouvert as { items: string[] }).items.push(item);
      } else {
        const nouveau: BlocCsm = puce ? { type: 'puces', items: [item] } : { type: 'numeros', items: [item] };
        ouvert = nouveau;
        blocs.push(nouveau);
      }
      continue;
    }
    if (ouvert !== null && (ouvert.type === 'puces' || ouvert.type === 'numeros') && /^\s{2,}/.test(brute)) {
      ouvert.items[ouvert.items.length - 1] += ` ${ligne}`;
      continue;
    }
    if (ouvert !== null && ouvert.type === 'texte') ouvert.lignes.push(ligne);
    else {
      const nouveau: BlocCsm = { type: 'texte', lignes: [ligne] };
      ouvert = nouveau;
      blocs.push(nouveau);
    }
  }
  return blocs;
}
