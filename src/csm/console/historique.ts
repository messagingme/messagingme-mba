import type { LigneHistorique } from './seance-store.pg';

/**
 * L'HISTORIQUE DES SÉANCES DU CSM DE LA CONSOLE (plan `docs/superpowers/plans/2026-12-21-csm-historique.md`) : ce que la
 * liste du panneau montre de chaque séance, et la recherche dedans.
 *
 * 🔴 LA RECHERCHE PORTE SUR LE TEXTE TEL QUE LE PANNEAU L'AFFICHE (décision de Julien du 2026-12-21) : les messages de la
 * personne et les réponses du CSM, sans leur mise en forme (le gras, le code, la cible d'un lien), jamais les résultats
 * des outils, qui portent du JSON et des données de contacts. Elle ignore les accents et la casse : on tape sans accent.
 */

/**
 * Les séances listées au plus. La rétention (30 jours sans activité) borne déjà l'historique, et l'aide le promet entier :
 * mesuré en production le 2026-12-22, huit séances par jour pour la personne la plus active, donc 240 sur 30 jours.
 */
export const HISTORIQUE_MAX = 300;
const TITRE_MAX = 80;
/** Les caractères gardés de part et d'autre du mot trouvé. */
const CONTEXTE = 60;

export interface ElementHistorique {
  id: string;
  titre: string;
  maj_le: string;
  ouverte: boolean;
  /** Présent seulement quand on cherche : le texte autour de l'occurrence, découpé pour mettre le mot en gras. */
  extrait: { avant: string; trouve: string; apres: string } | null;
  /** Le message qui porte l'occurrence, pour que le panneau y descende. */
  entree_id: string | null;
}

/** Le texte du CSM tel que le panneau l'affiche : sans `**`, sans `` ` ``, un lien réduit à sa phrase, les espaces réduits. */
export function texteAffiche(texte: string): string {
  return texte
    .replace(/\[([^\]\n]{1,200})\]\([^)\s]{1,2000}\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/^[ \t]*(?:#{1,3}|[-*•])[ \t]+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * La forme comparée (sans accent, en minuscules), et pour chacune de ses unités l'index du caractère d'origine : c'est ce
 * tableau qui ramène une occurrence trouvée dans la forme comparée au texte tel qu'il s'écrit.
 */
function formeComparee(texte: string): { forme: string; origine: number[] } {
  let forme = '';
  const origine: number[] = [];
  for (let i = 0; i < texte.length;) {
    const car = String.fromCodePoint(texte.codePointAt(i)!);
    const compare = car.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    forme += compare;
    for (let k = 0; k < compare.length; k += 1) origine.push(i);
    i += car.length;
  }
  return { forme, origine };
}

function extraitDe(texte: string, cherche: string): ElementHistorique['extrait'] {
  // 🔴 Le tri d'abord, sur le texte entier (relecture du lot : la correspondance caractère par caractère sur TOUT
  // l'historique coûtait 1,2 µs par caractère, un historique plein gelait la copie de l'API) : seul le message qui porte
  // le mot paie la table d'origine.
  if (!texte.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().includes(cherche)) return null;
  const { forme, origine } = formeComparee(texte);
  const pos = forme.indexOf(cherche);
  if (pos < 0) return null;
  const debut = origine[pos]!;
  const dernier = origine[pos + cherche.length - 1]!;
  const fin = dernier + String.fromCodePoint(texte.codePointAt(dernier)!).length;
  const de = Math.max(0, debut - CONTEXTE);
  const a = Math.min(texte.length, fin + CONTEXTE);
  return {
    avant: `${de > 0 ? '…' : ''}${texte.slice(de, debut)}`,
    trouve: texte.slice(debut, fin),
    apres: `${texte.slice(fin, a)}${a < texte.length ? '…' : ''}`,
  };
}

function titreDe(ligne: LigneHistorique): string {
  const texte = texteAffiche(ligne.premier);
  return texte.length > TITRE_MAX ? `${texte.slice(0, TITRE_MAX).trimEnd()}…` : texte;
}

/**
 * Les éléments de la liste. Sans recherche (`q` vide), toutes les séances, sans extrait. Avec, seulement celles qui
 * contiennent `q`, l'extrait pris dans le message le plus récent qui le porte (parmi les textes que le magasin
 * remonte, dans la borne `HISTORIQUE_CARACTERES_MAX`).
 */
export function elementsHistorique(lignes: readonly LigneHistorique[], q: string): ElementHistorique[] {
  const cherche = formeComparee(q.replace(/\s+/g, ' ').trim()).forme;
  return lignes.flatMap((l): ElementHistorique[] => {
    const base = { id: l.id, titre: titreDe(l), maj_le: l.majLe.toISOString(), ouverte: l.ouverte };
    if (cherche === '') return [{ ...base, extrait: null, entree_id: null }];
    for (let i = l.textes.length - 1; i >= 0; i -= 1) {
      const t = l.textes[i]!;
      const extrait = extraitDe(texteAffiche(t.texte), cherche);
      if (extrait !== null) return [{ ...base, extrait, entree_id: t.id }];
    }
    return [];
  });
}
