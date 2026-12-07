import type { VueMiseEnLigne } from '../mise-en-ligne/mise-en-ligne';
import { ECRANS, adresseEcran } from './ecran';

/**
 * Le bouton d'un envoi au oui (B8), tel que l'outil qui le prépare le rend : l'identifiant, ce que dit le bouton, le
 * lien de la page et son échéance, et la consigne. Rien ne part avant le clic d'un admin, que Claude ne peut pas donner.
 * Dans son propre module (lot 2 du CSM virtuel, B1) : `set_default_responder` vit dans `./outils-agent.ts`, que
 * `./outils-mise-en-ligne.ts` importe à son évaluation ; l'importer de là ferait une boucle.
 */
export function boutonDuOui(v: VueMiseEnLigne) {
  const lien = adresseEcran(ECRANS.miseEnLigne(v.id));
  return {
    go_live_id: v.id,
    bouton: v.libelle,
    lien,
    expire_le: v.expireLe,
    // Une correction rend caduques les propositions encore ouvertes sur la même automation, ou sur le répondeur : leur lien
    // ne sert plus.
    ...(v.remplacees && v.remplacees.length > 0
      ? {
        remplace: v.remplacees.map((r) => ({ go_live_id: r.id, bouton: r.libelle, changeait: r.change })),
        remplace_consigne: 'Dis à la personne que les boutons remplacés ne servent plus : seul ce lien règle ce qu’ils réglaient '
          + '(la même automation, ou qui répond au client). Il ne porte QUE ses propres changements : ce que changeaient les '
          + 'boutons remplacés (changeait) n’est pas repris. Pour le garder, prépare-le de nouveau : une automation, en un seul '
          + 'bouton avec tous ses changements ; une publication, par propose_go_live sans « repondeur ».',
      }
      : {}),
    consigne: `Écris ce lien EN ENTIER à la personne, seul sur sa ligne, en texte simple : ${lien} . Elle seule peut `
      + `accepter : un administrateur de l’espace, connecté à la console, clique sur « ${v.libelle} » (24 heures pour le `
      + 'faire). Rien ne part avant. Une fois cliqué, get_go_live (son go_live_id) rend le résultat ; pour une campagne ou '
      + 'une suppression de contacts, launch_campaign ou delete_contacts le prennent aussi.',
  };
}
