import { langueAffichee } from './locale';
import { prixLisible, type Devise } from './partage/devises';

/** Un prix d'abonnement, en centimes, dans la devise de l'espace et la langue affichée : « 15 € », « $19 », « ₺2.990 ». */
export const prixEn = (centimes: number, devise: Devise): string => prixLisible(centimes, devise, langueAffichee());
