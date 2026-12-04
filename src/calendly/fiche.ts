import type { UserFieldType } from '../crm/types';
import type { RdvStocke } from './store.pg';

/**
 * CE QUE LA FICHE D'UN CONTACT DIT DE SES RENDEZ-VOUS CALENDLY (tâche 4 du plan `2026-12-04-integration-calendly.md`).
 * Des fonctions PURES : la fiche se RECALCULE depuis tous les RDV reçus du contact, jamais depuis le dernier événement,
 * donc l'ordre d'arrivée des livraisons ne compte pas (un report livré à l'envers, un rattrapage qui relit le passé).
 */

/** Les clés des champs de l'intégration, fixes : les modèles et les scénarios d'un client les citent. */
export const CHAMPS_CALENDLY = {
  rdvPris: 'calendly_rdv_pris',
  dateRdv: 'calendly_date_rdv',
  dateRdvLisible: 'calendly_date_rdv_lisible',
  conseiller: 'calendly_conseiller',
  typeRdv: 'calendly_type_rdv',
  /** L'identifiant de l'invité, pour `https://calendly.com/reschedulings/{…}` et `…/cancellations/{…}` d'un bouton de modèle. */
  invite: 'calendly_invite',
} as const;

export const DECLARATIONS_CHAMPS_CALENDLY: readonly { cle: string; libelle: string; type: UserFieldType }[] = [
  { cle: CHAMPS_CALENDLY.rdvPris, libelle: 'RDV pris (Calendly)', type: 'text' },
  { cle: CHAMPS_CALENDLY.dateRdv, libelle: 'Date du RDV (Calendly)', type: 'datetime' },
  { cle: CHAMPS_CALENDLY.dateRdvLisible, libelle: 'Date du RDV en clair (Calendly)', type: 'text' },
  { cle: CHAMPS_CALENDLY.conseiller, libelle: 'Conseiller du RDV (Calendly)', type: 'text' },
  { cle: CHAMPS_CALENDLY.typeRdv, libelle: 'Type de RDV (Calendly)', type: 'text' },
  { cle: CHAMPS_CALENDLY.invite, libelle: 'Identifiant du RDV (Calendly)', type: 'text' },
];

/** Les trois déclencheurs d'automation, sur l'état de la FICHE : déclarés avec les autres (`web/lib/partage/automations.ts`). */
export { DECLENCHEURS_CALENDLY, type DeclencheurCalendly } from '../../web/lib/partage/automations';
import type { DeclencheurCalendly } from '../../web/lib/partage/automations';

export interface EtatFiche {
  rdvPris: boolean;
  /** Le RDV que la fiche montre : le prochain à venir, à défaut le plus récent. `null` quand aucun ne compte. */
  rdv: RdvStocke | null;
}

/**
 * Un RDV compte s'il est actif, OU s'il a été remplacé par un report dont le nouvel invité n'est pas encore arrivé : la
 * fiche ne passe jamais par Non pendant un report.
 */
export function rdvQuiComptent(rdv: readonly RdvStocke[]): RdvStocke[] {
  const presents = new Set(rdv.map((r) => r.inviteUri));
  return rdv.filter((r) => r.actif || (r.remplaceParUri !== null && !presents.has(r.remplaceParUri)));
}

export function etatDeLaFiche(rdv: readonly RdvStocke[], maintenant: Date): EtatFiche {
  const comptent = rdvQuiComptent(rdv);
  if (comptent.length === 0) return { rdvPris: false, rdv: null };
  const t = maintenant.getTime();
  const aVenir = comptent.filter((r) => r.debut.getTime() >= t).sort((a, b) => a.debut.getTime() - b.debut.getTime());
  if (aVenir[0]) return { rdvPris: true, rdv: aVenir[0] };
  const passes = [...comptent].sort((a, b) => b.debut.getTime() - a.debut.getTime());
  return { rdvPris: true, rdv: passes[0] ?? null };
}

/**
 * Le déclencheur d'un changement de fiche : au plus un. « Déplacé » seulement pour un VRAI report : le RDV montré après
 * remplace celui d'avant (l'ancien invité désigne le nouveau dans `rdvApres`), ou le même invité a changé de date. Un
 * autre RDV qui prend la place d'un RDV annulé change la date montrée sans rien déclencher (spec, « Les déclencheurs »).
 */
export function declencheurDe(avant: EtatFiche, apres: EtatFiche, rdvApres: readonly RdvStocke[]): DeclencheurCalendly | null {
  if (!avant.rdvPris && apres.rdvPris) return 'calendly_rdv_pris';
  if (avant.rdvPris && !apres.rdvPris) return 'calendly_rdv_annule';
  if (!avant.rdv || !apres.rdv || avant.rdv.debut.getTime() === apres.rdv.debut.getTime()) return null;
  const memeInvite = avant.rdv.inviteUri === apres.rdv.inviteUri;
  const ancien = rdvApres.find((r) => r.inviteUri === avant.rdv?.inviteUri);
  return memeInvite || ancien?.remplaceParUri === apres.rdv.inviteUri ? 'calendly_rdv_deplace' : null;
}

const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/**
 * « lundi 7 décembre à 14 h », dans le fuseau de l'espace : le même texte que le bloc « Fonction JS » du CSM
 * (`CODE_DATE_LISIBLE`), « 1er » pour le premier du mois, « 14 h 30 » quand il y a des minutes.
 */
export function dateLisible(d: Date, fuseau: string): string {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: fuseau, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
    }).formatToParts(d);
  } catch {
    return dateLisible(d, 'Europe/Paris');
  }
  const v = (t: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === t)?.value ?? NaN);
  const an = v('year'); const mois = v('month'); const jour = v('day'); const heure = v('hour'); const minute = v('minute');
  const jourSemaine = JOURS[new Date(Date.UTC(an, mois - 1, jour)).getUTCDay()] ?? '';
  return `${jourSemaine} ${jour}${jour === 1 ? 'er' : ''} ${MOIS[mois - 1] ?? ''} à ${heure} h${minute ? ` ${String(minute).padStart(2, '0')}` : ''}`;
}

/** Ce que la fiche reçoit pour un état : les valeurs à poser, et les champs à retirer. */
export function champsDeLaFiche(e: EtatFiche, fuseau: string): { poser: Record<string, string>; retirer: string[] } {
  const c = CHAMPS_CALENDLY;
  if (!e.rdvPris || !e.rdv) {
    return { poser: { [c.rdvPris]: 'Non' }, retirer: [c.dateRdv, c.dateRdvLisible, c.conseiller, c.typeRdv, c.invite] };
  }
  const poser: Record<string, string> = {
    [c.rdvPris]: 'Oui',
    [c.dateRdv]: e.rdv.debut.toISOString(),
    [c.dateRdvLisible]: dateLisible(e.rdv.debut, fuseau),
    [c.invite]: e.rdv.inviteId,
  };
  const retirer: string[] = [];
  if (e.rdv.conseiller) poser[c.conseiller] = e.rdv.conseiller; else retirer.push(c.conseiller);
  if (e.rdv.typeRdv) poser[c.typeRdv] = e.rdv.typeRdv; else retirer.push(c.typeRdv);
  return { poser, retirer };
}
