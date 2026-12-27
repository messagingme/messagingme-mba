import { NOMS_OFFRES, nomDeLOffre, type NomOffre } from './offre';

/**
 * Les règles de la fenêtre « Offre Entreprise » de `/ops` (`web/app/ops/page.tsx`), à part pour être testées : une
 * page Next ne peut rien exporter d'autre que son composant.
 */

/**
 * L'offre telle que `offre_de_l_espace` la rend (`base` est la Free), dite comme la console la dit (`nomDeLOffre`). Un nom
 * inconnu (un serveur plus récent) sort tel quel. Les onglets Clients, Activation et Crédits la lisent ici : deux copies
 * locales de cette fonction ignoraient le Solo (2026-12-27).
 */
export function nomOffreLue(o: string, t: (fr: string, en: string) => string): string {
  const nom = o === 'base' ? 'free' : o;
  return (NOMS_OFFRES as readonly string[]).includes(nom) ? nomDeLOffre(nom as NomOffre, t) : o;
}

/** Les offres dans l'ordre de la grille, telles que la base les nomme : le choix de l'onglet Clients. */
export const OFFRES_LUES = ['base', 'solo', 'pro', 'business', 'entreprise'] as const;

/** Une conservation saisie : vide = le défaut de l'instance (`null`), sinon un entier de 0 (jamais purgée) à 3650. */
export function lireConservation(saisie: string): number | null | 'invalide' {
  const s = saisie.trim();
  if (s === '') return null;
  if (!/^[0-9]+$/.test(s)) return 'invalide';
  const n = Number(s);
  return n <= 3650 ? n : 'invalide';
}

/** Un entier saisi dans ses bornes : vide = le défaut (`null`). */
function lireEntier(saisie: string, min: number, max: number): number | null | 'invalide' {
  const s = saisie.trim();
  if (s === '') return null;
  if (!/^[0-9]+$/.test(s)) return 'invalide';
  const n = Number(s);
  return n >= min && n <= max ? n : 'invalide';
}

/**
 * La limite de contacts posée dans /ops, ceux qui écrivent compris (2026-11-25) : vide = sans limite pour une Entreprise, les
 * 5 000 de la grille pour un Business ; sinon de 1 à 100 000 000 (les bornes du serveur).
 */
export const lireLimiteContacts = (saisie: string): number | null | 'invalide' => lireEntier(saisie, 1, 100_000_000);

/** La commission négociée d'une Entreprise : vide = 10 %, sinon un ENTIER de 0 à 100 (une décimale rendrait la vue illisible). */
export const lireCommissionEntreprise = (saisie: string): number | null | 'invalide' => lireEntier(saisie, 0, 100);

/** La commission des messages WhatsApp négociée d'une Entreprise : vide = la commission globale, sinon un ENTIER de 0 à 100. */
export const lireCommissionMessages = (saisie: string): number | null | 'invalide' => lireEntier(saisie, 0, 100);

/**
 * Le plafond de sécurité de l'IA d'une Entreprise, en euros par mois (Entreprise illimitée, lot B) : vide = le défaut de
 * l'instance (100 €), sinon un entier de 1 à 1 000 000. Jamais 0 : pour lever la contrainte d'un client, on le relève.
 */
export const lirePlafondIa = (saisie: string): number | null | 'invalide' => lireEntier(saisie, 1, 1_000_000);

/** Les utilisateurs d'un Business (spec Business) : vide = les cinq de la grille, sinon un entier de 1 à 10 000. */
export const lireUtilisateursBusiness = (saisie: string): number | null | 'invalide' => lireEntier(saisie, 1, 10_000);

/**
 * La fin de l'essai d'un Business (révision du Crédit WhatsApp, 2026-11-04), saisie AAAA-MM-JJ : minuit UTC de ce jour,
 * en ISO. Une date vide, mal écrite ou qui n'existe pas (le 30 février) est refusée. L'heure ne décide de rien : seule la
 * confirmation de l'essai (la case décochée) ouvre l'option Crédit WhatsApp.
 */
export const lireFinEssaiBusiness = (saisie: string): string | 'invalide' => {
  const s = saisie.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'invalide';
  const d = new Date(`${s}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? 'invalide' : d.toISOString();
};

/**
 * Le retrait d'une offre posée à la main (Business ou Entreprise) laisse-t-il le numéro fourni sans couverture ? Oui quand
 * aucune autre ne la remplace et que le serveur signale un numéro fourni que rien d'autre ne couvre
 * (`alertes.numeroFourniSansCouverture`) : sa fin se lance, suspendu tout de suite puis résilié 7 jours plus tard. L'écran
 * exige alors une confirmation (jaune 6 de la relecture du sous-lot A).
 */
export function retraitCoupeLeNumero(
  avant: { entreprise: boolean; business: boolean }, apres: { entreprise: boolean; business: boolean }, numeroSansCouverture: boolean,
): boolean {
  return (avant.entreprise || avant.business) && !apres.entreprise && !apres.business && numeroSansCouverture;
}

/**
 * La nouvelle conservation peut-elle PURGER des conversations ? Oui dès qu'elle n'est pas « jamais » (0) et qu'on ne
 * sait pas qu'elle allonge l'actuelle : l'actuelle infinie (0) ou inconnue (`null`, le défaut de l'instance) ne se
 * compare pas, et un raccourcissement purge, au prochain passage, ce qui est plus ancien. C'est irréversible.
 */
export function conservationPeutPurger(actuelle: number | null, nouvelle: number | null): boolean {
  if (nouvelle === actuelle) return false;
  if (nouvelle === 0) return false;
  if (nouvelle !== null && actuelle !== null && actuelle !== 0 && nouvelle >= actuelle) return false;
  return true;
}
