import { urlRecuperable } from '../lib/page-distante';

/**
 * L'ADRESSE CANONIQUE D'UNE BOUTIQUE WOOCOMMERCE (plan 2026-12-05, lot 1, tâche 2), celle qu'on garde et sur laquelle
 * chaque appel se construit : `https://`, hôte en minuscules, sans port, sans identifiants, le sous-dossier gardé
 * (WordPress installé sous `/boutique`), sans barre finale, sans requête ni fragment.
 *
 * Tolérés à la saisie : l'adresse sans schéma, `http://` (passée en `https://` : seul HTTPS est accepté, et la sonde dit
 * si la boutique ne répond pas), et l'adresse de l'admin ou de l'API que le marchand a sous les yeux (`/wp-admin/...`,
 * `/wp-json/...`, retirées). 🔴 L'adresse vient du client : `urlRecuperable` refuse un hôte interne AVANT tout appel, et
 * chaque appel passe ensuite par `fetchPublic`, qui revérifie à la connexion.
 */

/** La borne de la colonne `woocommerce_boutiques.adresse` (migration 0347), et son motif. */
export const ADRESSE_MAX = 300;
const FORME = /^https:\/\/[^/?#]+(\/[^?#]*[^/?#])?$/;

export function adresseBoutique(brut: unknown): string | null {
  if (typeof brut !== 'string') return null;
  let saisie = brut.trim();
  if (saisie === '' || saisie.length > ADRESSE_MAX + 50) return null;
  if (/^http:\/\//i.test(saisie)) saisie = `https://${saisie.slice(7)}`;
  else if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(saisie)) saisie = `https://${saisie}`;
  let url: URL;
  try {
    url = new URL(saisie);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '') return null;
  const chemin = url.pathname
    .replace(/\/(wp-admin|wp-json|wp-login\.php)(\/.*)?$/i, '')
    .replace(/\/+$/, '');
  const adresse = `https://${url.hostname.toLowerCase()}${chemin}`;
  if (adresse.length > ADRESSE_MAX || !FORME.test(adresse) || !urlRecuperable(adresse)) return null;
  return adresse;
}
