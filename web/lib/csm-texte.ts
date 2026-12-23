import { segmentsFiche } from './aide-fiche';
import { CHEMIN_CSM, CLE_SURE_MOTIF, PAGE_DU_OUI } from './partage/cibles-console';
import { ECRANS_CONSOLE } from './partage/ecrans-console';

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

/**
 * Un morceau de ligne du texte du CSM : du texte, du gras, du code, une phrase liée à une zone de la console, ou une
 * ADRESSE (`lien`, parité des deux CSM, lot 6) : écrite en clair, ou sous un libellé (`[libellé](adresse)`, `etiquette`).
 */
export type SegmentCsm = { texte: string; gras?: true; code?: true; repere?: string; lien?: string; etiquette?: true };

/**
 * Une phrase liée à une zone : `[personne ne répond](repere:choisir_repondeur)`, ou à un objet de l'espace (4.4 c) :
 * `[l'agent « Accueil »](objet:agent:<uuid>)`. Le panneau en tire une flèche vers la zone ou l'objet
 * (`web/lib/partage/cibles-console.ts`) ; la clé est vérifiée par le panneau, jamais suivie comme une adresse. Celle d'un
 * objet se garde entière (`objet:agent:<uuid>`, `objet:champ:<clé>`) : lettres, chiffres, `_` et `-` seuls, rien qui puisse
 * sortir d'un sélecteur ni d'une adresse ; `zoneCsm` exige ensuite un uuid, ou une clé pour les objets qui en ont une.
 */
// Une adresse sous un libellé, `[libellé](https://…)` ou `[libellé](/chemin)`, est la quatrième forme (lot 6). La cinquième :
// un repère ou un objet mal formé, dont seul le libellé se lit (essai 413 : la personne lisait `(objet:agent_meta_…:pfbid…)`).
const LIEN_REPERE = new RegExp(
  '\\[([^\\]\\n]{1,200})\\]\\((?:repere:([a-z]+(?:_[a-z]+)*)'
  + `|(objet:[a-z]+(?:_[a-z]+)*:${CLE_SURE_MOTIF})`
  + '|(https?:\\/\\/[^\\s()<>]{1,2000}|\\/[a-z][^\\s()<>]{0,2000})'
  + '|(?:repere|objet):[^()\\n]{0,2000})\\)', 'g');

/**
 * Une adresse écrite EN CLAIR dans le texte (parité des deux CSM, lot 6, Julien à l'essai 401 : le lien de la page du oui
 * « n'était pas un lien cliquable », « je dois faire un copié-collé dans la barre d'adresse ») : une adresse `http(s)`, ou
 * un chemin de la console précédé d'un blanc, d'une parenthèse ou d'un guillemet. ⚠️ Sans `(?<=…)` : un vieux Safari ne
 * le lit pas, et la regex casserait tout le panneau au chargement.
 */
const ADRESSE_EN_CLAIR = /(https?:\/\/[^\s<>"«»“”]+)|(^|[\s(«“])(\/[a-z][a-z0-9-]*(?:\/[A-Za-z0-9_-]+)*(?:\?[^\s<>"«»“”]*)?(?:#[^\s<>"«»“”]*)?)/g;
/** La ponctuation qui finit la phrase, jamais l'adresse : « … ?id=x. » ne garde pas son point. */
const PONCTUATION_FINALE = /[.,;:!?)\]}'’"]+$/;
/** Le premier segment d'un chemin : `/mise-en-ligne?id=x` donne `mise-en-ligne`. */
const premierSegment = (chemin: string): string => chemin.split(/[/?#]/)[1] ?? '';
/**
 * 🔴 Les pages HORS DE LA COQUILLE (la connexion, une invitation, le consentement d'une application, l'exploitation) : un
 * texte du CSM, qu'un contenu de tiers peut avoir guidé, ne mène jamais là, quelle que soit la forme du lien.
 */
export const HORS_DE_LA_COQUILLE: ReadonlySet<string> = new Set(['autoriser', 'brancher', 'invite', 'login', 'reset', 'ops', 'signup', 'forgot']);
/**
 * Les écrans de la console qu'une adresse du texte du CSM peut ouvrir (la carte, la page du oui, et les adresses que le CSM
 * ouvre), quelle que soit sa forme (en clair, sous un libellé, ou absolue) : `/mcp`, `24/7` ou `et/ou` restent du texte.
 */
const ECRANS_LIABLES: ReadonlySet<string> = new Set([
  ...Object.values(ECRANS_CONSOLE), PAGE_DU_OUI, ...Object.values(CHEMIN_CSM).filter((c): c is string => typeof c === 'string'),
].map(premierSegment).filter((s) => s !== '' && !HORS_DE_LA_COQUILLE.has(s)));
/** Ce chemin mène-t-il à un écran liable de la console ? */
const estLiable = (chemin: string): boolean => ECRANS_LIABLES.has(premierSegment(chemin));

/** Le texte d'un morceau découpé en texte et en adresses écrites en clair, sa mise en forme (gras) gardée. */
function adressesEnClair(seg: SegmentCsm): SegmentCsm[] {
  if (seg.code) return [seg];
  const out: SegmentCsm[] = [];
  const garde = seg.gras ? { gras: true as const } : {};
  let dernier = 0;
  for (const m of seg.texte.matchAll(ADRESSE_EN_CLAIR)) {
    const debut = (m.index ?? 0) + (m[1] !== undefined ? 0 : m[2]!.length);
    const brute = m[1] ?? m[3]!;
    const adresse = brute.replace(PONCTUATION_FINALE, '');
    const liable = m[1] !== undefined ? /^https?:\/\/[^/?#\s]+/.test(adresse) : estLiable(adresse);
    if (!liable) continue;
    if (debut > dernier) out.push({ texte: seg.texte.slice(dernier, debut), ...garde });
    out.push({ texte: adresse, lien: adresse, ...garde });
    dernier = debut + adresse.length;
  }
  if (dernier === 0) return [seg];
  if (dernier < seg.texte.length) out.push({ texte: seg.texte.slice(dernier), ...garde });
  return out;
}

/** Le gras, le code et les adresses en clair d'un texte sans phrase liée. */
const enLigne = (texte: string): SegmentCsm[] => segmentsFiche(texte).flatMap(adressesEnClair);

/** Les morceaux d'une ligne : les phrases liées d'abord, puis le gras, le code et les adresses du reste (`segmentsFiche`). */
export function segmentsDuCsm(ligne: string): SegmentCsm[] {
  const out: SegmentCsm[] = [];
  let dernier = 0;
  for (const m of ligne.matchAll(LIEN_REPERE)) {
    const debut = m.index ?? 0;
    if (debut > dernier) out.push(...enLigne(ligne.slice(dernier, debut)));
    // Un chemin sous un libellé suit la même liste qu'un chemin en clair (relecture du lot 6) : hors d'elle, tout reste du texte.
    const repere = m[2] ?? m[3];
    if (m[4] !== undefined && m[4].startsWith('/') && !estLiable(m[4])) out.push(...enLigne(m[0]));
    else if (m[4] !== undefined) out.push({ texte: m[1]!, lien: m[4], etiquette: true });
    else if (repere !== undefined) out.push({ texte: m[1]!, repere });
    else out.push(...enLigne(m[1]!));
    dernier = debut + m[0].length;
  }
  if (dernier < ligne.length) out.push(...enLigne(ligne.slice(dernier)));
  return out;
}

/** La longueur d'un nom de fichier cité au CSM. */
export const NOM_CITE_MAX = 80;

/**
 * Un nom de fichier cité au CSM (le bouton de la médiathèque du panneau, relecture du lot 6) : le nom vient du poste de la
 * personne, il ne doit rien pouvoir écrire d'autre dans son message. Sur une ligne, sans crochets, guillemets ni chevrons
 * qui sortiraient de sa citation ou feraient un lien, borné ; vide, « document ».
 */
export function nomCite(nom: string): string {
  const propre = nom.replace(/[[\]«»"“”`<>()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NOM_CITE_MAX).trim();
  return propre === '' ? 'document' : propre;
}

/**
 * Où mène une adresse du texte du CSM (lot 6) : un écran liable de la console (`interne`, son chemin, que le panneau ouvre à
 * côté de lui comme ses autres liens), une page d'ailleurs en `https` (`externe`, ouverte dans un nouvel onglet), ou `null`
 * (une adresse illisible, un autre protocole, une page d'ailleurs en `http`, une page de la console hors de la liste, celles
 * hors de la coquille comprises : elle reste du texte). `origine` : celle de la console.
 */
export function destinationDuLien(adresse: string, origine: string): { interne: string } | { externe: string } | null {
  let url: URL;
  try {
    url = new URL(adresse, origine);
  } catch {
    return null;
  }
  if (url.origin === origine) {
    return url.pathname.startsWith('/') && !url.pathname.startsWith('//') && estLiable(url.pathname)
      ? { interne: `${url.pathname}${url.search}${url.hash}` } : null;
  }
  return url.protocol === 'https:' && !adresse.startsWith('/') ? { externe: url.href } : null;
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
