import type { ContenuDuModele } from '../../web/lib/partage/contenu-modele';
import { contenuDuModele, type BoutonDuSite } from '../chat-site/contenu';
import type { TemplateButton } from '../meta/templates';
import type { AffichageDuModele, TplInfo } from '../workflow/envois-bloc';

/**
 * L'affichage d'un modèle dans la langue ENVOYÉE, ou `null`. La lecture partagée retombe sur le nom seul quand elle ne
 * connaît pas encore cette langue : son texte serait alors celui d'une autre.
 */
export const affichageDansLaLangue = (lu: TplInfo | null, langue: string): AffichageDuModele | null =>
  (lu !== null && lu.langue === langue ? lu.affichage ?? null : null);

/** Un caractère que `jsonb` refuse (un demi-emoji laissé par une coupe, un octet nul) ferait perdre toute la ligne du fil. */
const propre = (texte: string): string => texte.replace(/\p{Surrogate}/gu, '').replaceAll('\0', '');

const sansLien = (boutons: readonly Partial<TemplateButton>[] | undefined): TemplateButton[] =>
  (boutons ?? []).map((b) => ({ type: b.type ?? 'QUICK_REPLY', text: b.text ?? '' }));
const libelles = (boutons: readonly BoutonDuSite[]): string[] => boutons.map((b) => propre(b.texte));

/**
 * CE QUE LE CONTACT A LU D'UN MODÈLE, à garder dans le fil : le rendu du chat du site (`contenuDuModele`), sur les composants
 * de CET envoi, réduit à ce qui se montre (`ContenuDuModele`).
 *
 * 🔴 Jamais une levée : elle tourne après un envoi que Meta a accepté, et l'échec d'un affichage ne doit coûter ni le message
 * ni sa ligne dans le fil. `null` : on ne sait pas le rendre, le fil garde son libellé.
 */
export function contenuDuModeleEnvoye(affichage: AffichageDuModele | null, components: readonly unknown[]): ContenuDuModele | null {
  if (affichage === null) return null;
  try {
    const rendu = contenuDuModele({
      body: affichage.body,
      ...(affichage.headerText ? { headerText: affichage.headerText } : {}),
      ...(affichage.footer ? { footer: affichage.footer } : {}),
      // Sans adresse : son suffixe est le jeton du contact. `boutonsNonRelus` n'est pas repris : le LIBELLÉ d'un bouton d'appel est juste.
      buttons: sansLien(affichage.buttons),
      ...(affichage.carousel ? { carousel: { cards: affichage.carousel.cards.map((c) => ({ body: c.body ?? '', buttons: sansLien(c.buttons) })) } } : {}),
    }, components);
    if ('refus' in rendu) return null;
    const fichier = fichierDEntete(components);
    return {
      texte: propre(rendu.texte),
      ...(rendu.titre ? { titre: propre(rendu.titre) } : {}),
      ...(fichier ? { fichier } : {}),
      ...(rendu.pied ? { pied: propre(rendu.pied) } : {}),
      ...(rendu.boutons ? { boutons: libelles(rendu.boutons) } : {}),
      ...(rendu.cartes ? { cartes: rendu.cartes.map((c) => ({ texte: propre(c.texte), boutons: libelles(c.boutons) })) } : {}),
    };
  } catch {
    return null;
  }
}

/** Le genre et le nom du fichier d'en-tête, tels que `buildTemplateComponents` les a posés. */
function fichierDEntete(components: readonly unknown[]): ContenuDuModele['fichier'] {
  const entete = (components as readonly { type: string; parameters?: { type: string; document?: { filename?: string } }[] }[])
    .find((c) => c.type === 'header')?.parameters?.[0];
  const genre = entete?.type;
  if (genre !== 'image' && genre !== 'video' && genre !== 'document') return undefined;
  const nom = entete?.document?.filename;
  return { genre, ...(nom ? { nom: propre(nom) } : {}) };
}
