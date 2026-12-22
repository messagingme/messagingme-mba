import { createHash, randomInt, timingSafeEqual } from 'node:crypto';

/**
 * LE MOT DE PASSE D'UNE PAGE DE PROPOSITION : le nom de la page puis huit chiffres, `Exemple-4821-7396`. Il se dicte au
 * téléphone, donc ni la casse, ni les tirets, ni les accents ne comptent.
 * 🔴 Le nom se devine (c'est l'adresse) : seuls les huit chiffres protègent la page. Huit et non six, pour que le plafond
 * d'essais par réseau suffise sans avoir à fermer une page qu'on attaque, ce qui la fermerait aussi au client.
 */
export function nouveauMotDePasse(nom: string): string {
  const chiffres = String(randomInt(0, 100_000_000)).padStart(8, '0');
  const lisible = nom.split('-').map((mot) => mot.charAt(0).toUpperCase() + mot.slice(1)).join('-');
  return `${lisible}-${chiffres.slice(0, 4)}-${chiffres.slice(4)}`;
}

const reduire = (motDePasse: string): string => motDePasse.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '');
const empreinte = (motDePasse: string): Buffer => createHash('sha256').update(reduire(motDePasse)).digest();

/**
 * Les empreintes et non les textes : même longueur, donc une comparaison à temps constant. 🔴 Un code réglé sans lettre ni
 * chiffre n'ouvre à personne : réduit à rien, il égalerait une saisie vide.
 */
export const memeMotDePasse = (saisi: string, attendu: string): boolean =>
  reduire(attendu) !== '' && timingSafeEqual(empreinte(saisi), empreinte(attendu));
