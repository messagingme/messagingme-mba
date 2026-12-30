import { MOTIF_DESABONNE, MOTIF_SANS_ACCORD_MARKETING } from '../campaign/guardrails';
import { MOTIF_DESABONNE_RCS, REFUS_FIL_TENU_AUTOMATIQUE, REFUS_FIL_TENU_OPERATEUR, REFUS_RCS_INJOIGNABLE } from '../workflow/executor';
import { DEBUT_LIMITE_OFFRE, REFUS_SANS_NUMERO } from '../csm/suivi/controle';
import { REFUS_DEJA_NE, REFUS_EVENEMENT_EN_COURS, REFUS_SCENARIOS_HORS_OFFRE } from '../workflow/lancements';

/**
 * LES AUTOMATIONS NON PARTIES (plan `docs/superpowers/plans/2026-12-16-automations-non-parties.md`). Quand le scénario d'une
 * automation ne démarre pas, le lanceur rend la raison en texte ; elle s'écrit au journal des échecs de scénario, que
 * l'écran des erreurs de la console montre et que le suivi après séance compte, sauf les refus de cette liste fermée : ils
 * disent la vie normale d'une conversation ou un réglage de l'espace, pas une automation cassée. Chaque texte est importé
 * de sa source, chacun avec sa raison.
 */
export const REFUS_DE_DEPART_NORMAUX: ReadonlyArray<{ texte: string; raison: string }> = [
  { texte: MOTIF_DESABONNE, raison: 'le contact a dit STOP' },
  { texte: MOTIF_DESABONNE_RCS, raison: 'le contact s’est désabonné du RCS' },
  { texte: MOTIF_SANS_ACCORD_MARKETING, raison: 'un modèle Marketing ne part pas sans l’accord du contact' },
  { texte: REFUS_FIL_TENU_OPERATEUR, raison: 'un opérateur tient la conversation : le déclenchement ne lui prend pas la main' },
  { texte: REFUS_FIL_TENU_AUTOMATIQUE, raison: 'un opérateur ou l’agent de Meta tient la conversation' },
  { texte: REFUS_EVENEMENT_EN_COURS, raison: 'un parcours d’événement tient le contact, ce démarrage lui cède la place' },
  { texte: REFUS_SCENARIOS_HORS_OFFRE, raison: 'l’offre de l’espace gèle ses scénarios' },
  { texte: REFUS_DEJA_NE, raison: 'le parcours de cet événement est déjà né : une nouvelle tentative ne le rejoue pas' },
  { texte: REFUS_RCS_INJOIGNABLE, raison: 'la messagerie du contact ne reçoit pas le RCS' },
];

/**
 * Les refus d'un réglage de l'espace, reconnus DANS le texte : le bloc les compose derrière le nom de son modèle
 * (« template « X » : Limite de votre offre atteinte … »). Les mêmes que le suivi après séance range parmi les normaux,
 * d'où leur source commune (`src/csm/suivi/controle.ts`, tenue contre le code par `tests/csm-suivi.test.ts`).
 */
export const REFUS_DE_DEPART_NORMAUX_CONTENUS: ReadonlyArray<{ texte: string; raison: string }> = [
  { texte: DEBUT_LIMITE_OFFRE, raison: 'une limite de l’offre : elle se lève en changeant d’offre' },
  { texte: REFUS_SANS_NUMERO, raison: 'aucun numéro rattaché à l’espace : un réglage de l’espace' },
];

/** Le début du refus d'un tour perdu pendant les effets (`executor.ts`, `apply`) : une course entre deux traitements. */
export const DEBUT_TOUR_PERDU = 'tour perdu pendant les effets';

/**
 * Ce refus de démarrage est-il normal (rien à consigner) ? Une égalité de texte pour les refus rendus tels quels ; une
 * présence pour ceux qu'un bloc compose ; un début pour le tour perdu, qui porte sa cause.
 */
export function estUnRefusNormalDeDepart(raison: string): boolean {
  return REFUS_DE_DEPART_NORMAUX.some((r) => r.texte === raison)
    || REFUS_DE_DEPART_NORMAUX_CONTENUS.some((r) => raison.includes(r.texte))
    || raison.startsWith(DEBUT_TOUR_PERDU);
}

/**
 * La raison d'un déclenchement ignoré au plafond horaire d'une automation. 🔴 Sans le contact ni l'heure : le journal n'écrit
 * une même raison qu'une fois par heure (`enregistrerRefusDeDepart`), un texte qui varie remplirait l'écran des erreurs.
 */
export function raisonDuPlafondHoraire(plafond: number): string {
  return `plafond de ${plafond} démarrages par heure atteint, les contacts suivants ne reçoivent rien jusqu’à ce que le compte redescende`;
}

/** Le texte consigné : l'automation, puis la raison telle que le lanceur la rend. */
export function texteDuRefusDeDepart(nomAutomation: string, raison: string): string {
  return `automation « ${nomAutomation} » : ${raison}`;
}
