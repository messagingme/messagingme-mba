import type { OffreEspace } from '../offres/offre.pg';

/**
 * LE PRINCIPAL DU COMPTE D'UN ESPACE, tel que son offre le dit (`OffreEspace.compte`, lu avec elle, sans requête de plus).
 * C'est la clé de tout compteur de flux d'une limite de la formule (lot 2) : un compte a UN compteur, pas un par numéro.
 * L'espace lui-même s'il est seul ou principal, et quand l'offre est illisible : pendant une panne, un compteur garde la
 * clé de son espace et ne se mêle à aucun autre.
 */
export function compteDe(offre: Pick<OffreEspace, 'compte'>, tenantId: string): string {
  return offre.compte?.principalId ?? tenantId;
}

/**
 * CE QUI SE DIT UNE FOIS PAR COMPTE SE DIT AU PRINCIPAL (lot 2 des comptes) : une alerte ou un e-mail de limite part pour
 * l'espace principal, quel que soit le numéro qui l'a déclenché. La limite est celle du compte, et la réservation « une
 * par jour » se fait alors sur lui : deux numéros pleins le même jour n'écrivent pas deux fois à la même équipe.
 */
export function pourLeCompte<A extends unknown[]>(
  offres: { offreDe(tenantId: string): Promise<OffreEspace> },
  dire: (principalId: string, ...suite: A) => Promise<void>,
): (tenantId: string, ...suite: A) => Promise<void> {
  return async (tenantId, ...suite) => dire(compteDe(await offres.offreDe(tenantId), tenantId), ...suite);
}

/**
 * LES ESPACES D'UN BALAYAGE QUI ÉCRIT UNE FOIS PAR COMPTE (lot 2 des comptes) : tous, sauf les numéros ajoutés. L'usage
 * qu'un tel balayage lit est celui du compte, le même pour chacun de ses numéros : il passe par le principal seul, et
 * c'est son équipe qui reçoit. Une offre illisible ou en panne garde l'espace : au pire un e-mail en double, jamais un perdu.
 */
export async function sansLesNumerosAjoutes(
  offres: { offreDe(tenantId: string): Promise<Pick<OffreEspace, 'compte'>> }, espaces: readonly string[],
): Promise<string[]> {
  const gardes: string[] = [];
  for (const espace of espaces) {
    const ajoute = await offres.offreDe(espace).then((o) => o.compte?.ajoute === true, () => false);
    if (!ajoute) gardes.push(espace);
  }
  return gardes;
}
