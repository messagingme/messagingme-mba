import { MESSAGE_GRILLE_ABSENTE, MESSAGE_PLACE_MANQUANTE, MESSAGE_REFUS_CREDIT } from '../../credit-whatsapp/refus';
import { RAISON_BUDGET_CAMPAGNE } from '../../campaign/engine';
import { MESSAGE_NUMERO_DELIE, MESSAGE_NUMERO_SUSPENDU } from '../../meta/numero-delie';
import { REFUS_MBA_NON_RETIRE, REFUS_RCS_INJOIGNABLE } from '../../workflow/executor';

/** Catégorie figée lors de l'écriture ; les lignes anciennes restent classées à la lecture par leur texte. */
export type MotifEchecScenario = 'refus_normal' | 'panne_passagere' | 'meta_normal' | 'defaut';

/** Début du refus d'une limite d'offre, composé derrière le nom du modèle. */
export const DEBUT_LIMITE_OFFRE = 'Limite de votre offre atteinte';
/** Refus d'un envoi sans numéro rattaché. */
export const REFUS_SANS_NUMERO = 'aucun numéro WhatsApp rattaché à ce workspace';
/** Le texte commun du bloc « Envoyer au MBA », qui mêle plusieurs refus normaux. */
export const DEBUT_MBA_NON_CONFIE = 'bloc « Envoyer au MBA » : le contact n’a pas pu être confié à l’agent de Meta';

export const REFUS_NORMAUX: ReadonlyArray<{ texte: string; raison: string }> = [
  ...Object.values(MESSAGE_REFUS_CREDIT).map((texte) => ({
    texte, raison: 'la ligne de crédit ou le budget des messages : un réglage de l’espace, pas ce qui a été mis en ligne',
  })),
  { texte: MESSAGE_PLACE_MANQUANTE, raison: 'une place de la ligne de crédit : un réglage de l’offre' },
  { texte: MESSAGE_GRILLE_ABSENTE, raison: 'les tarifs de Meta non chargés : notre panne, que l’alarme du budget suit' },
  { texte: RAISON_BUDGET_CAMPAGNE, raison: 'le budget des messages arrête la campagne : un réglage de l’espace' },
  { texte: MESSAGE_NUMERO_DELIE, raison: 'le numéro de l’espace délié : un geste d’administrateur à l’Accueil' },
  { texte: MESSAGE_NUMERO_SUSPENDU, raison: 'l’abonnement du numéro impayé ou terminé : l’offre, pas ce qui a été mis en ligne' },
  { texte: DEBUT_LIMITE_OFFRE, raison: 'une limite de l’offre : elle se lève en changeant d’offre, pas en corrigeant' },
  { texte: REFUS_SANS_NUMERO, raison: 'aucun numéro rattaché à l’espace : un réglage de l’espace' },
  { texte: DEBUT_MBA_NON_CONFIE, raison: 'un STOP, un contact bloqué ou un refus de Meta, que le texte ne distingue pas' },
  { texte: REFUS_MBA_NON_RETIRE, raison: 'Meta n’a pas lâché le contact de la liste de son agent : une panne de Meta' },
  { texte: REFUS_RCS_INJOIGNABLE, raison: 'la messagerie du contact ne reçoit pas le RCS' },
];

export const PANNES_PASSAGERES: ReadonlyArray<{ motif: RegExp; raison: string }> = [
  { motif: /Connection terminated|ECONNRESET|ECONNREFUSED|ETIMEDOUT|socket hang up|timeout exceeded when trying to connect/u, raison: 'une coupure réseau ou de la base' },
  { motif: /Meta API error \(HTTP 5\d\d\)/u, raison: 'Meta indisponible' },
];

export const CODES_META_NORMAUX: ReadonlyMap<number, string> = new Map([
  [131026, 'le destinataire n’a pas pu recevoir le message (pas de WhatsApp, version trop ancienne)'],
  [131049, 'la limite des messages marketing que Meta fixe par personne'],
  [131050, 'le contact a arrêté les messages marketing'],
  [130429, 'le débit d’envoi de Meta atteint, passager'],
  [131016, 'Meta momentanément indisponible'],
  [131056, 'trop de messages au même contact en peu de temps'],
  [131000, 'une erreur inconnue de Meta, passagère'],
  [131042, 'le moyen de paiement du compte chez Meta : le compte, pas ce qui a été mis en ligne'],
  [131031, 'le compte bloqué par Meta'],
  [130497, 'un pays où Meta interdit au compte d’écrire'],
  [131048, 'le plafond anti-spam du numéro : sa qualité, pas ce qui a été mis en ligne'],
]);

function codesDuTexte(texte: string): number[] {
  return [...texte.matchAll(/(?<!\d)(13\d{4})(?!\d)/gu)].map((m) => Number(m[1]));
}

/** La décision historique du CSM, calculée une seule fois pour les nouvelles lignes. */
export function motifEchecScenario(texte: string): MotifEchecScenario {
  if (REFUS_NORMAUX.some((r) => texte.includes(r.texte))) return 'refus_normal';
  if (PANNES_PASSAGERES.some((p) => p.motif.test(texte))) return 'panne_passagere';
  if (codesDuTexte(texte).some((c) => CODES_META_NORMAUX.has(c))) return 'meta_normal';
  return 'defaut';
}

export function estUnRefusNormal(texte: string): boolean {
  return motifEchecScenario(texte) !== 'defaut';
}

/** Une valeur SQL inconnue reste sur le chemin historique, par prudence lors des déploiements. */
export function estUnRefusNormalDuJournal(motif: string | null, texte: string): boolean {
  if (motif === 'refus_normal' || motif === 'panne_passagere' || motif === 'meta_normal') return true;
  if (motif === 'defaut') return false;
  return estUnRefusNormal(texte);
}
