import { segmentsFiche } from './aide-fiche';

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

/** Un morceau de ligne du texte du CSM : du texte, du gras, du code, ou une phrase liée à une zone de la console. */
export type SegmentCsm = { texte: string; gras?: true; code?: true; repere?: string };

/**
 * Une phrase liée à une zone : `[personne ne répond](repere:choisir_repondeur)`, ou à un objet de l'espace (4.4 c) :
 * `[l'agent « Accueil »](objet:agent:<uuid>)`. Le panneau en tire une flèche vers la zone ou l'objet
 * (`web/lib/partage/cibles-console.ts`) ; la clé est vérifiée par le panneau, jamais suivie comme une adresse. Celle d'un
 * objet se garde entière (`objet:agent:<uuid>`, `objet:champ:<clé>`) : lettres, chiffres, `_` et `-` seuls, rien qui puisse
 * sortir d'un sélecteur ni d'une adresse ; `zoneCsm` exige ensuite un uuid, ou une clé pour les objets qui en ont une.
 */
const LIEN_REPERE = /\[([^\]\n]{1,200})\]\((?:repere:([a-z]+(?:_[a-z]+)*)|(objet:[a-z]+(?:_[a-z]+)*:[A-Za-z0-9][A-Za-z0-9_-]{0,79}))\)/g;

/** Les morceaux d'une ligne : les phrases liées d'abord, puis le gras et le code du reste (`segmentsFiche`). */
export function segmentsDuCsm(ligne: string): SegmentCsm[] {
  const out: SegmentCsm[] = [];
  let dernier = 0;
  for (const m of ligne.matchAll(LIEN_REPERE)) {
    const debut = m.index ?? 0;
    if (debut > dernier) out.push(...segmentsFiche(ligne.slice(dernier, debut)));
    out.push({ texte: m[1]!, repere: m[2] ?? m[3]! });
    dernier = debut + m[0].length;
  }
  if (dernier < ligne.length) out.push(...segmentsFiche(ligne.slice(dernier)));
  return out;
}

/**
 * Les phrases liées d'un message dont la clé est connue, dans l'ordre où le panneau les rend (blocs, puis lignes ou points,
 * puis morceaux) : la n-ième porte `data-fleche-source="<message>:<n>"`. Le même découpage que le rendu, sinon la flèche
 * d'office viserait une source qu'aucun bouton ne porte (relecture de la 4.4 b).
 */
export function liensDuCsm(texte: string, connu: (cle: string) => boolean): string[] {
  const out: string[] = [];
  for (const b of blocsDuCsm(texte)) {
    const lignes = b.type === 'titre' ? [b.texte] : b.type === 'texte' ? b.lignes : b.items;
    for (const l of lignes) {
      for (const s of segmentsDuCsm(l)) if (s.repere !== undefined && connu(s.repere)) out.push(s.repere);
    }
  }
  return out;
}

/** La première phrase liée d'un message dont la clé est connue (`<message>:0`), ou `null`. */
export function premierRepere(texte: string, connu: (cle: string) => boolean): string | null {
  return liensDuCsm(texte, connu)[0] ?? null;
}

/**
 * Le lien qu'un message neuf ouvre d'office (4.4 f, Julien : « être précis, particulièrement si tu demandes au client de
 * faire des trucs ») : son premier lien de GESTE (un bouton, un champ), sinon son premier lien ; avec son rang, qui nomme
 * la phrase d'où part la flèche. Un message qui lie des alternatives (deux réponses d'une même question) ouvre leur BLOC
 * (`bloc`, relecture de la 4.5) : entourer la première choisirait pour la personne. `null` : aucun lien connu.
 */
export function lienAOuvrir(
  texte: string, connu: (cle: string) => boolean, estUnGeste: (cle: string) => boolean,
  bloc?: (cles: readonly string[]) => { cle: string; rang: number } | null,
): { cle: string; rang: number } | null {
  return liensAOuvrir(texte, connu, estUnGeste, bloc)[0] ?? null;
}

/** Les gestes d'un même message entourés ensemble, au plus : au-delà, les flèches se croisent et ne guident plus. */
export const GESTES_ENTOURES_MAX = 3;

/**
 * TOUS les liens qu'un message neuf ouvre d'office (essai 371, Julien : « ce qui serait top c'est qu'il y ait 2 flèches sur
 * le même texte ») : chacun de ses gestes, dans l'ordre du texte, une fois chacun et trois au plus ; sans geste, sa
 * première mention seule ; un bloc d'alternatives seul (4.5). Le premier décide de l'écran ouvert. Vide : aucun lien connu.
 */
export function liensAOuvrir(
  texte: string, connu: (cle: string) => boolean, estUnGeste: (cle: string) => boolean,
  bloc?: (cles: readonly string[]) => { cle: string; rang: number } | null,
): { cle: string; rang: number }[] {
  const liens = liensDuCsm(texte, connu);
  if (liens.length === 0) return [];
  const desAlternatives = bloc?.(liens) ?? null;
  if (desAlternatives !== null) return [desAlternatives];
  const gestes: { cle: string; rang: number }[] = [];
  liens.forEach((cle, rang) => {
    if (gestes.length < GESTES_ENTOURES_MAX && estUnGeste(cle) && !gestes.some((g) => g.cle === cle)) gestes.push({ cle, rang });
  });
  return gestes.length > 0 ? gestes : [{ cle: liens[0]!, rang: 0 }];
}
