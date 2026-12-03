import type { RegleGroupe } from './groupes.pg';

/**
 * À QUI UN GROUPE DONNE LA CONVERSATION QU'ON LUI ENVOIE (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`,
 * lot 3, tâche 3.3). Pur : le magasin lit les candidats sous le verrou du groupe, ce module choisit, le magasin écrit.
 *
 * Les candidats sont déjà filtrés par le magasin : membres du groupe, rôle EFFECTIF `agent` (décision de Julien du
 * 2026-12-02 : managers et admins supervisent, ils ne reçoivent rien automatiquement), actifs, déjà connectés une fois.
 * `null` = personne : la conversation reste au niveau du groupe, un manager la confiera.
 */
export interface Candidat {
  userId: string;
  /** 0 à 100. Ne compte qu'au hasard : 50 reçoit moitié moins que 100, 0 ne reçoit rien. */
  poids: number;
  /** La dernière conversation que ce groupe lui a donnée ; `null` = jamais. */
  derniereReceptionLe: Date | null;
  /** Son entrée dans le groupe : départage deux candidats qui n'ont jamais rien reçu. */
  entreLe: Date;
}

/**
 * Le destinataire, ou `null`. `aleatoire` rend un nombre de [0, 1[ (`Math.random` en production, fixé dans les tests).
 *
 * - `aucune` : personne, par définition ;
 * - `hasard` : tirage proportionnel au poids, parmi les poids non nuls, dans un ordre STABLE (par identifiant) : la base
 *   rend ses lignes dans un ordre quelconque, et un tirage qui dépendrait de cet ordre ne se rejouerait pas en test ;
 * - `tour_de_role` : qui n'a jamais reçu d'abord, puis la réception la plus ancienne, puis l'entrée la plus ancienne, puis
 *   l'identifiant. Le poids n'y joue pas.
 */
export function choisirDestinataire(regle: RegleGroupe, candidats: readonly Candidat[], aleatoire: () => number): string | null {
  if (regle === 'aucune' || candidats.length === 0) return null;
  if (regle === 'hasard') {
    const ponderes = candidats.filter((c) => c.poids > 0).sort((a, b) => a.userId.localeCompare(b.userId));
    const total = ponderes.reduce((s, c) => s + c.poids, 0);
    if (total <= 0) return null;
    let reste = Math.min(Math.max(aleatoire(), 0), 1 - Number.EPSILON) * total;
    for (const c of ponderes) {
      if (reste < c.poids) return c.userId;
      reste -= c.poids;
    }
    // Inatteignable hors arrondi flottant : le dernier pondéré.
    return ponderes[ponderes.length - 1]!.userId;
  }
  // Jamais reçu (`null`) passe devant toute date.
  const avant = (x: Date | null, y: Date | null): number =>
    x === null ? (y === null ? 0 : -1) : y === null ? 1 : x.getTime() - y.getTime();
  return [...candidats].sort((a, b) =>
    avant(a.derniereReceptionLe, b.derniereReceptionLe)
    || a.entreLe.getTime() - b.entreLe.getTime()
    || a.userId.localeCompare(b.userId))[0]!.userId;
}
