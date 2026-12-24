import type { Canal } from '../../web/lib/partage/canaux';
import { PREFIXE_VISITEUR, estAdresseDeVisiteur } from '../../web/lib/partage/visiteur';

/**
 * Identité d'un contact, côté serveur : un numéro (E.164), un BSUID (business-scoped user id, quand le client n'a pas
 * partagé son numéro) ou un identifiant de visiteur du site. `contacts` porte les trois colonnes, avec « au moins une ».
 * La règle d'affichage « numéro sinon BSUID » n'est pas centralisée ici : elle vit côté front
 * (`web/lib/api.ts`, `contactIdentity`) et est réécrite dans `src/api/sends-build.ts` et `src/campaign/build.ts`.
 */

/**
 * 🔴 UN VISITEUR DU SITE SE RECONNAÎT À SON ADRESSE, ET À ELLE SEULE. Son identifiant (`contacts.visiteur_id`) est aussi le
 * `wa_id` de sa conversation et de ses parcours, la clé par laquelle tout le produit route déjà. Chaque chemin qui reçoit une
 * adresse sait donc quoi faire, sans que son appelant ait à y penser : écrire à un visiteur, c'est écrire dans son panneau.
 * Un numéro n'a que des chiffres et un BSUID ne commence jamais ainsi : l'API, l'import et la console refusent ce préfixe.
 */
export { PREFIXE_VISITEUR, estAdresseDeVisiteur };

/** Le même jugement dans une requête, sur la colonne ou le paramètre qui porte l'adresse. */
export const estVisiteurSql = (adresse: string): string => `left(${adresse}, ${PREFIXE_VISITEUR.length}) = '${PREFIXE_VISITEUR}'`;

/** Le canal d'un fil : `site` pour un visiteur, quoi que passe l'appelant ; sinon celui qu'il donne, WhatsApp par défaut. */
export function canalDuFil(waId: string, sinon: Canal = 'whatsapp'): Canal {
  return estAdresseDeVisiteur(waId) ? 'site' : sinon;
}

/**
 * L'adresse d'une fiche (son `wa_id`) : les chiffres du numéro sans « + » s'il existe, sinon le BSUID, sinon l'identifiant du
 * visiteur ; null si aucun. C'est la clé de routage telle que Meta l'émet (cf. `classifyWaId` : un numéro est stocké
 * `'+' + chiffres`). 🔴 Le numéro d'abord : une fiche qui a les deux est un contact WhatsApp, jamais un visiteur.
 * `visiteurId` est REQUIS : une lecture qui l'oublie rendrait un visiteur sans adresse, en silence. `null` se justifie là où
 * il n'a pas de sens (un numéro seul, ou le champ « WhatsApp ID », qu'un visiteur n'a pas).
 */
export function waIdOf(
  phoneE164: string | null | undefined, bsuid: string | null | undefined, visiteurId: string | null | undefined,
): string | null {
  if (phoneE164) return phoneE164.replace(/[^0-9]/g, '');
  return bsuid ?? visiteurId ?? null;
}

/**
 * Même règle pour une cible d'envoi qui porte les deux identités dans un seul champ (le `toE164` d'un
 * destinataire de campagne : E.164 avec « + », ou BSUID opaque). Une divergence créerait deux conversations
 * pour un même contact.
 */
export function waIdOfTarget(toE164OrBsuid: string): string {
  return toE164OrBsuid.startsWith('+') ? toE164OrBsuid.replace(/[^0-9]/g, '') : toE164OrBsuid;
}

/**
 * Classe le `wa_id` d'un message entrant en numéro, visiteur du site ou BSUID. 7 à 15 chiffres = numéro (E.164), stocké
 * `'+' + chiffres` (cohérent avec le matching `'+' || wa_id` de l'inbox) ; tout le reste est un BSUID opaque.
 * Heuristique à confirmer le jour où Meta enverra un vrai BSUID.
 */
export function classifyWaId(waId: string): { phoneE164?: string; bsuid?: string; visiteurId?: string } {
  const t = waId.trim();
  if (/^\d{7,15}$/.test(t)) return { phoneE164: `+${t}` };
  if (estAdresseDeVisiteur(t)) return { visiteurId: t };
  return { bsuid: t };
}
