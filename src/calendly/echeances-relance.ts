import { heureEnMots } from '../automation/echeances';

/**
 * CE QU'UN OUI FAIT AUX INVITATIONS EN ATTENTE D'UNE RELANCE CALENDLY (pilote Calendly du CSM, lot C ; brief, étape 3).
 * Le pendant, pour la relance des invités sans RDV, de ce que le lot B compte pour un rappel de date. Ce compte bouge avec
 * l'heure : il n'entre JAMAIS dans l'empreinte du oui.
 *
 * Le balayage relance une invitation quand son échéance (l'envoi plus le délai) est passée d'au moins la grâce et d'au
 * plus la tolérance (`runRelanceSweep`) : au-delà, elle ne part plus. Changer le délai change donc l'échéance de chaque
 * invitation encore sans décision. 🔴 Le compte se fait EN BASE, sans plafond (`PgRelancesCalendlyStore.compterRelances`) :
 * une lecture bornée des invitations taisait la rafale du clic dès quelques milliers d'invitations. Les seuils se posent
 * ici, sur l'heure d'envoi ; `compterEnMemoire` est le modèle que la requête suit, mot pour mot (faux des tests, parité).
 *
 * Ce sont des INVITATIONS qu'on compte : à l'échéance, le balayage écarte encore un contact qui a réservé depuis, répondu
 * STOP, été bloqué ou déjà été relancé par cette automation, et le plafond horaire de l'automation borne la rafale.
 */

/** Les seuils, sur l'heure d'envoi d'une invitation, qui disent ce que deviendra sa relance. */
export interface SeuilsRelance {
  /** Envoyée avant : son échéance n'est due sous aucune des deux règles (la borne basse de la lecture). */
  depuis: Date;
  /** Envoyée APRÈS : sa nouvelle échéance est à venir. */
  aVenirApres: Date;
  /** Envoyée à partir de là, et pas après `aVenirApres` : sa nouvelle échéance est passée depuis moins que la tolérance. */
  aussitotDepuis: Date;
  /** Envoyée à partir de là : son ancienne échéance était encore due (à venir, ou dans la tolérance). null : aucune règle d'avant. */
  ancienneDueDepuis: Date | null;
}

export function seuilsDeRelance(now: number, toleranceMs: number, apresMs: number, avantMs: number | null): SeuilsRelance {
  return {
    depuis: new Date(now - toleranceMs - Math.max(apresMs, avantMs ?? 0)),
    aVenirApres: new Date(now - apresMs),
    aussitotDepuis: new Date(now - toleranceMs - apresMs),
    ancienneDueDepuis: avantMs === null ? null : new Date(now - toleranceMs - avantMs),
  };
}

/** Ce que la base compte pour ces seuils, parmi les invitations encore sans décision envoyées depuis `depuis`. */
export interface ComptesRelance {
  aVenir: number;
  /** Parmi les à venir, celles dont l'ancienne échéance était encore due. */
  aVenirDues: number;
  aussitot: number;
  /** Nouvelle échéance passée au-delà de la tolérance, alors que l'ancienne était encore due. */
  perdues: number;
  /** L'envoi de la plus ancienne des à venir : sa relance est la prochaine. */
  premiereAVenir: Date | null;
}

/** Le modèle de la requête, en mémoire : les mêmes seuils, les mêmes bornes (incluses ou exclues). */
export function compterEnMemoire(invitations: readonly Date[], s: SeuilsRelance): ComptesRelance {
  const out: ComptesRelance = { aVenir: 0, aVenirDues: 0, aussitot: 0, perdues: 0, premiereAVenir: null };
  for (const inv of invitations) {
    const t = inv.getTime();
    if (t < s.depuis.getTime()) continue;
    const ancienneDue = s.ancienneDueDepuis !== null && t >= s.ancienneDueDepuis.getTime();
    if (t > s.aVenirApres.getTime()) {
      out.aVenir += 1;
      if (ancienneDue) out.aVenirDues += 1;
      if (out.premiereAVenir === null || t < out.premiereAVenir.getTime()) out.premiereAVenir = inv;
    } else if (t >= s.aussitotDepuis.getTime()) {
      out.aussitot += 1;
    } else if (ancienneDue) {
      out.perdues += 1;
    }
  }
  return out;
}

export interface EcheancesRelance {
  aVenir: number;
  /** Les à venir dont l'échéance change alors que l'ancienne était encore due (sinon, une relance neuve). */
  deplacees: number;
  /** La plus proche des relances à venir : son échéance, et celle d'avant si elle est déplacée. */
  prochaine: { apres: Date; avant: Date | null } | null;
  aussitot: number;
  perdues: number;
}

/** Les comptes en échéances : à délai égal, rien n'est déplacé ; la prochaine porte son heure d'avant si elle bouge. */
export function echeancesDesComptes(c: ComptesRelance, s: SeuilsRelance, apresMs: number, avantMs: number | null): EcheancesRelance {
  const delaiChange = avantMs !== null && avantMs !== apresMs;
  const p = c.premiereAVenir;
  const pDue = p !== null && s.ancienneDueDepuis !== null && p.getTime() >= s.ancienneDueDepuis.getTime();
  return {
    aVenir: c.aVenir,
    deplacees: delaiChange ? c.aVenirDues : 0,
    prochaine: p === null ? null : {
      apres: new Date(p.getTime() + apresMs),
      avant: delaiChange && pDue ? new Date(p.getTime() + avantMs!) : null,
    },
    aussitot: c.aussitot,
    perdues: c.perdues,
  };
}

const nombre = (n: number, une: string, plusieurs: string): string => (n === 1 ? `1 ${une}` : `${n} ${plusieurs}`);

/** L'en-tête des lignes de relances : elles valent pour l'heure de la préparation, pas pour celle du clic. */
export const enteteRelances = (now: number, timeZone: string): string =>
  `Les invitations en attente de relance, comptées à la préparation (${heureEnMots(new Date(now), timeZone)}) :`;

/** Ce qui reste vrai pour chaque relance, quel que soit le compte : elle est relue juste avant de partir. */
export const RELANCE_RELUE =
  'Chaque relance est relue juste avant de partir : un contact qui a réservé depuis, répondu STOP, été bloqué ou déjà été '
  + 'relancé par cette automation n’en reçoit pas.';

export interface ContexteRelances {
  /** Le délai d'une relance déjà allumée sur ce bloc change : les échéances déplacées se disent. */
  changement: boolean;
  /** La relance passe à un autre bloc d'invitation : « aucune invitation » parle du nouveau. */
  nouveauBloc: boolean;
  /** Le plafond horaire de l'automation (0 : aucun) : la rafale du clic au-delà ne part pas. */
  plafondParHeure: number;
}

/**
 * Les lignes de la page du oui, sous leur en-tête : la règle qui restera allumée (`ech`, null si le clic la quitte), puis
 * ce que la règle quittée perd (`quittees` : ses invitations encore dues), puis la relecture au départ.
 */
export function lignesRelances(
  ech: EcheancesRelance | null, quittees: number, timeZone: string, ctx: ContexteRelances, now: number,
): string[] {
  const lignes: string[] = [enteteRelances(now, timeZone)];
  if (ech !== null) lignes.push(...lignesDeLaRegle(ech, timeZone, ctx));
  if (quittees > 0) lignes.push(ligneRelancesQuittees(quittees));
  if (ech !== null && ech.aVenir + ech.aussitot > 0) lignes.push(RELANCE_RELUE);
  return lignes;
}

function lignesDeLaRegle(ech: EcheancesRelance, timeZone: string, ctx: ContexteRelances): string[] {
  if (ech.aVenir + ech.aussitot + ech.perdues === 0) {
    return [ctx.nouveauBloc ? 'Aucune invitation du nouveau bloc n’attend de relance.' : 'Aucune invitation n’attend de relance.'];
  }
  const lignes: string[] = [];
  if (ech.aVenir > 0) {
    const prochaine = ech.prochaine === null ? ''
      : ` : la prochaine partira le ${heureEnMots(ech.prochaine.apres, timeZone)}`
        + (ech.prochaine.avant !== null ? ` au lieu du ${heureEnMots(ech.prochaine.avant, timeZone)}` : '');
    const deplacees = ctx.changement && ech.deplacees > 0 ? `, dont ${ech.deplacees} à une nouvelle heure` : '';
    lignes.push(`${nombre(ech.aVenir, 'invitation a sa relance à venir', 'invitations ont leur relance à venir')}${deplacees}${prochaine}.`);
  }
  if (ech.aussitot > 0) {
    lignes.push(ech.aussitot === 1
      ? '1 invitation a son échéance tout juste passée : sa relance partirait aussitôt le clic.'
      : `${ech.aussitot} invitations ont leur échéance tout juste passée : leurs relances partiraient aussitôt le clic.`);
    if (ctx.plafondParHeure > 0 && ech.aussitot > ctx.plafondParHeure) {
      const reste = ech.aussitot - ctx.plafondParHeure;
      lignes.push(`Au plus ${ctx.plafondParHeure} relances partent par heure pour cette automation : au moins ${reste} de celles-ci `
        + `${reste === 1 ? 'ne partira' : 'ne partiront'} pas.`);
    }
  }
  if (ech.perdues > 0) {
    lignes.push(ech.perdues === 1
      ? '1 invitation n’aura pas de relance : sa nouvelle échéance est déjà passée, alors que l’ancienne était encore due.'
      : `${ech.perdues} invitations n’auront pas de relance : leur nouvelle échéance est déjà passée, alors que l’ancienne était encore due.`);
  }
  return lignes;
}

/** La ligne d'une relance quittée (autre déclencheur, autre bloc d'invitation) : ses invitations encore dues la perdent. */
export function ligneRelancesQuittees(perdues: number): string {
  return perdues === 1
    ? '1 invitation de l’ancienne règle n’aura plus de relance.'
    : `${perdues} invitations de l’ancienne règle n’auront plus de relance.`;
}
