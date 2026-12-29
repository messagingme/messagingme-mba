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

/** Un espace au-delà des numéros que couvre la formule de son compte : la limite et son maximum, pour le refus d'offre. */
export interface HorsOffreNumero {
  limite: 'numeros';
  max: number;
  offre: Offre;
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
      return (await d.rang(tenantId)) >= max ? { limite: 'numeros', max, offre } : null;
    },
  };
}
