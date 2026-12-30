import { journaliser } from '../lib/journal';
import type { Offre } from '../offres/offres';
import type { SourceOffres } from '../offres/offre.pg';

/**
 * 🔴 LES NUMÉROS EN TROP D'UN COMPTE (spec `docs/superpowers/specs/2026-12-29-plusieurs-numeros-design.md`, décision de
 * Julien du 2026-12-29 : gelés, les plus anciens gardés). Quand la formule couvre moins de numéros que le compte n'en a
 * (retour en Free, du Pro au Solo), les espaces ajoutés en dernier sont gelés : rien n'en part, l'API et l'IA refusent d'y
 * agir. Rien n'est effacé, et rien n'est ÉCRIT non plus : le gel se calcule du rang de l'espace dans son compte
 * (`PgComptesStore.rang`, 0 pour le principal) contre la limite `numeros` de la formule, et se lève seul quand elle revient.
 * Une formule qui couvre N numéros sert les rangs 0 à N-1.
 */

/**
 * Un espace au-delà des numéros que couvre la formule de son compte : la limite et son maximum, pour le refus d'offre, et
 * son rang, pour que ce refus nomme la formule qui couvre CE numéro (`phraseLimite`).
 */
export interface HorsOffreNumero {
  limite: 'numeros';
  max: number;
  offre: Offre;
  rang: number;
}

/** La question que posent la fabrique d'envoi, la garde des clés et la réception, au même endroit. */
export interface GelNumeros {
  horsOffre(tenantId: string): Promise<HorsOffreNumero | null>;
}

/**
 * Le gel des numéros, sur l'offre en cache. Le rang n'est lu que pour un espace AJOUTÉ d'une formule qui limite les
 * numéros : un espace seul ou principal, c'est-à-dire tous les espaces d'avant les comptes, ne paie aucune requête de plus.
 * 🔴 Jamais en Business ni en Entreprise, comme pour les membres (`creerGelMembres`) : un contrat négocié ne coupe personne
 * sur un chiffre tapé, la limite n'y bloque que les ajouts. Ni quand l'offre est illisible : `compte` est alors absent, et
 * une panne de lecture ne gèle rien.
 */
export function creerGelNumeros(d: { offres: SourceOffres; rang(tenantId: string): Promise<number> }): GelNumeros {
  return {
    async horsOffre(tenantId) {
      const { offre, droits, compte } = await d.offres.offreDe(tenantId);
      if (compte?.ajoute !== true) return null;
      if (offre === 'entreprise' || offre === 'business') return null;
      const max = droits.limites.numeros;
      if (max === null) return null;
      const rang = await d.rang(tenantId);
      return rang >= max ? { limite: 'numeros', max, offre, rang } : null;
    },
  };
}

/**
 * « Ce numéro est-il gelé ? », pour la fabrique d'envoi, qui ne connaît que le numéro : l'espace du numéro, puis la seule
 * règle du gel (`GelNumeros`). Un numéro inconnu n'est pas gelé, et l'offre n'est pas lue pour lui.
 */
export function creerLectureGel(d: { espaceDuNumero(phoneNumberId: string): Promise<string | null>; gel: GelNumeros }): (phoneNumberId: string) => Promise<boolean> {
  return async (phoneNumberId) => {
    const tenantId = await d.espaceDuNumero(phoneNumberId);
    return tenantId !== null && (await d.gel.horsOffre(tenantId)) !== null;
  };
}

/**
 * LE DÉGEL DES CAMPAGNES. Une campagne qui bute sur un numéro gelé passe en pause `numero_gele`, sans échéance. Rien ne
 * s'écrit quand la formule revient couvrir le numéro : c'est ce balayage qui lève alors les pauses de l'espace, comme celui
 * des abonnements lève celles d'un numéro suspendu. Une panne sur un espace n'arrête pas les autres. Rend le nombre de
 * campagnes reprises.
 */
export async function leverLesPausesDuGel(d: { espacesEnPause(): Promise<string[]>; gel: GelNumeros; leverPauses(tenantId: string): Promise<number> }): Promise<number> {
  let reprises = 0;
  for (const tenantId of await d.espacesEnPause()) {
    try {
      if ((await d.gel.horsOffre(tenantId)) !== null) continue;
      reprises += await d.leverPauses(tenantId);
    } catch (err) {
      journaliser('error', 'gel_reprise_des_campagnes', { tenantId, err });
    }
  }
  return reprises;
}

/**
 * « Cet espace est-il fermé ? », pour la distribution des événements : suspendu (ou en cours de suppression), ou gelé. Aucune
 * ligne d'envoi n'est alors écrite, donc rien n'est à rejouer au dégel. Le gel n'est pas lu pour un espace suspendu.
 */
export function creerEspaceFerme(d: { verrouille(tenantId: string): Promise<boolean>; gel: GelNumeros }): (tenantId: string) => Promise<boolean> {
  return async (tenantId) => (await d.verrouille(tenantId)) || (await d.gel.horsOffre(tenantId)) !== null;
}

/**
 * LA PLACE D'UN VISITEUR DU CHAT DU SITE, GEL COMPRIS (lot 2 des comptes). Le chat répond à un visiteur qui est devant son
 * écran : il demande d'abord s'il a une place (`PgContactStore.aUnePlace`). Dans un espace gelé, la réception n'accepte
 * aucun inconnu (`creerRefusDesEntrants`) : le chat ne lui répond donc pas non plus, sinon son message serait écarté juste
 * après. Un contact déjà connu de l'espace garde sa place, comme sur WhatsApp.
 */
export function creerPlaceDuVisiteur(d: {
  gel: Pick<GelNumeros, 'horsOffre'>;
  contacts: { aUnePlace(tenantId: string, waId: string): Promise<boolean>; sansFicheActive(tenantId: string, waIds: readonly string[]): Promise<string[]> };
}): (tenantId: string, waId: string) => Promise<boolean> {
  return async (tenantId, waId) => {
    if ((await d.gel.horsOffre(tenantId)) === null) return d.contacts.aUnePlace(tenantId, waId);
    return (await d.contacts.sansFicheActive(tenantId, [waId])).length === 0;
  };
}
