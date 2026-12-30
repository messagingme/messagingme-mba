/**
 * LES COMPTES À PLUSIEURS NUMÉROS, CE QUE `/ops` EN LIT ET EN ÉCRIT (lot 2, livraison C) : une seule forme, pour le serveur
 * (`src/comptes/gestion.pg.ts`, `src/http/ops-comptes.ts`) et pour l'écran (`web/components/OpsComptes.tsx`).
 */
export type OffreDuCompte = 'base' | 'solo' | 'pro' | 'business' | 'entreprise';

/** Pourquoi deux espaces ne se réunissent pas. L'ordre est celui où le geste les lit. */
export const REFUS_DE_RATTACHEMENT = [
  'inconnu', 'meme_espace', 'principal_ajoute', 'deja_ajoute', 'deja_principal', 'agence', 'abonne', 'essai', 'formule_propre', 'numeros_atteints',
] as const;
export type RefusDeRattachement = (typeof REFUS_DE_RATTACHEMENT)[number];

/** Pourquoi un numéro ne se détache pas. `inconnu` est partagé avec le rattachement. */
export type RefusDeDetachement = 'inconnu' | 'pas_ajoute' | 'sans_administrateur';

/** La phrase de chaque refus, lue par l'exploitant dans `/ops`. */
export const PHRASE_DU_REFUS: Record<RefusDeRattachement | RefusDeDetachement, string> = {
  inconnu: 'espace inconnu',
  meme_espace: 'un espace ne se rattache pas à lui-même',
  principal_ajoute: 'ce premier numéro est lui-même rattaché à un compte',
  deja_ajoute: 'cet espace est déjà rattaché à un compte',
  deja_principal: 'cet espace a déjà des numéros rattachés : détachez-les d’abord',
  agence: 'une agence et les espaces de ses clients ne se réunissent pas en compte',
  abonne: 'cet espace paie un abonnement : il doit être résilié avant le rattachement',
  essai: 'cet espace est en essai gratuit : attendez la fin de l’essai',
  formule_propre: 'cet espace a une formule posée dans /ops : retirez-la d’abord',
  numeros_atteints: 'la formule du compte ne couvre pas un numéro de plus',
  pas_ajoute: 'cet espace n’est pas rattaché à ce compte',
  sans_administrateur: 'cet espace n’aurait plus aucun administrateur à lui : réactivez-en un depuis sa console avant de le détacher',
};

/** Un compteur du compte après le rattachement, et la limite de la formule (`null` : sans limite). */
export interface Jauge { apres: number; max: number | null }

/** Ce que le compte deviendrait : compté par les fragments du compte, dans une transaction annulée. */
export interface ApercuDeRattachement {
  principal: { id: string; nom: string; offre: OffreDuCompte };
  espace: { id: string; nom: string };
  /** `geles` : les numéros que la formule ne couvrirait pas, les plus récents. */
  numeros: Jauge & { geles: number };
  personnes: Jauge;
  contacts: Jauge;
}

/** Un compte à plusieurs numéros : le premier d'abord, puis les numéros ajoutés dans l'ordre de leur ajout. */
export interface CompteLu {
  principal: { id: string; nom: string; offre: OffreDuCompte };
  numerosMax: number | null;
  espaces: Array<{ id: string; nom: string; premier: boolean; ajouteLe: string | null; gele: boolean }>;
}

export type ReponseApercu = { refus: null; apercu: ApercuDeRattachement } | { refus: RefusDeRattachement; message: string };
