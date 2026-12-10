import { MESSAGE_MAX } from '../../http/support';
import { ficheEnTexte } from '../fiche-besoin';
import { LIBELLE_RENDEZ_VOUS } from '../../../web/lib/partage/rendez-vous';

/**
 * L'ESCALADE VERS L'ÉQUIPE DEPUIS LA CONSOLE (lot 4 du CSM, livraison 4.6 a). Une demande au Support (`contact_support`)
 * part avec la fiche de besoin de la séance, jointe par la console : le modèle écrit la demande dans les mots de la personne,
 * et n'a plus à recopier ni à abréger la fiche de mémoire. Quand l'équipe propose des rendez-vous (sa page de réservation,
 * `CSM_LIEN_RENDEZ_VOUS`, une variable du serveur, jamais dans le dépôt public : décision de Julien du 2026-12-09), le
 * panneau montre le bouton sous la demande partie. L'outil MCP, lui, ne change pas : Claude Code s'en sert aussi.
 */
export const OUTIL_DE_L_ESCALADE = 'contact_support';

/** Ce qui sépare la demande du CSM de la fiche jointe, dans le message que l'équipe reçoit. */
export const SEPARATEUR_FICHE = '\n\n---\nFiche de besoin tenue par le CSM de la console :\n';

/**
 * Les arguments de la demande, son message suivi de la fiche de la séance, le tout dans la borne de l'outil (`MESSAGE_MAX`,
 * qu'il refuse de dépasser). Un message absent ou vide part tel quel : l'outil le refuse lui-même, avec sa raison.
 */
export function avecLaFiche(args: Record<string, unknown>, fiche: unknown): Record<string, unknown> {
  const message = args.message;
  if (typeof message !== 'string' || message.trim() === '') return args;
  const texte = ficheEnTexte(fiche, MESSAGE_MAX - message.length - SEPARATEUR_FICHE.length);
  return texte === '' ? args : { ...args, message: `${message}${SEPARATEUR_FICHE}${texte}` };
}

/**
 * La fiche telle que la console la joindra à cette demande (son texte, sans le séparateur), ou `null` : rien ne partira avec.
 * L'accord de l'admin la montre (relecture de la 4.6 a : il annonçait la fiche sans la montrer, et même quand il n'y en
 * avait pas ; après une lecture de messages de tiers, l'admin accorde ce qu'il voit, fiche comprise). Le pas la recalcule
 * à l'envoi sur la même fiche : pendant l'accord, la file attend et rien ne la change.
 */
export function ficheJointe(argumentsJson: string, fiche: unknown): string | null {
  let args: unknown;
  try {
    args = JSON.parse(argumentsJson === '' ? '{}' : argumentsJson);
  } catch {
    return null;
  }
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return null;
  const message = (args as Record<string, unknown>).message;
  const envoye = avecLaFiche(args as Record<string, unknown>, fiche).message;
  return typeof message === 'string' && typeof envoye === 'string' && envoye !== message
    ? envoye.slice(message.length + SEPARATEUR_FICHE.length) : null;
}

/** Ce que le modèle lit en tête du résultat d'une demande partie, quand le panneau montre le bouton : il n'écrit aucune adresse. */
export const LIGNE_RENDEZ_VOUS = `Le panneau montre sous cette demande le bouton « ${LIBELLE_RENDEZ_VOUS.fr} » (« ${LIBELLE_RENDEZ_VOUS.en} »`
  + ' dans une console en anglais) : dites-le à la personne, sous ce libellé, sans écrire d’adresse.';
