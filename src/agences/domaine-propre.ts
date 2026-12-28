import { resolveCname } from 'node:dns/promises';
import { z } from 'zod';

/**
 * LE DOMAINE PROPRE D'UNE AGENCE (0383) : `app.son-agence.fr` mène ses clients à son adresse neutre, où est la console.
 *
 * 🔴 Il RENVOIE, il ne sert aucune page (2026-12-28) : son DNS est à l'agence, elle peut le faire pointer ailleurs ou laisser
 * expirer le domaine, et une session vit dans le stockage de l'adresse qui l'a ouverte. Trois gardes le tiennent, chacune seule
 * suffisante : le renvoi chez Vercel (`renvoyerAdresse`), celui de la console pour tout hôte qui n'est pas à nous
 * (`web/next.config.mjs`), et le CORS, qui ne connaît que nos adresses et celles du domaine des agences.
 *
 * 🔴 Son CNAME mène à l'adresse neutre de CETTE agence : le même enregistrement branche le domaine et prouve à qui il est. Mener à
 * « chez nous » ne suffirait pas, une autre agence prendrait un domaine dont le DNS vient d'être posé.
 *
 * 🔴 On n'y ENVOIE jamais : aucun lien à jeton (invitation, mot de passe) n'y mène (`adresses.ts`).
 */

/** Un nom sous un de ces domaines est à nous, ou à notre hébergeur : aucune agence ne le prend. */
const A_NOUS = ['messagingme.app', 'messagingme.fr', 'vercel.app', 'localhost'];
const ETIQUETTE = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const DOMAINE = new RegExp(`^(?:${ETIQUETTE}\\.){2,}[a-z][a-z0-9-]{0,61}[a-z0-9]$`);
const sous = (nom: string, domaine: string): boolean => nom === domaine || nom.endsWith(`.${domaine}`);

export const saisieDomaine = (domaineAgences: string) => z.object({
  domaine: z.string().trim().toLowerCase().max(253, 'Cette adresse est trop longue.')
    .regex(DOMAINE, 'Donnez un sous-domaine de votre site, comme app.votre-agence.fr, sans https ni barre.')
    .refine((d) => ![...A_NOUS, domaineAgences].some((a) => sous(d, a)), 'Cette adresse n’est pas à vous : prenez un sous-domaine de votre propre site.'),
}).strict();

const DELAI_MS = 3_000;

/** Le CNAME de ce domaine mène-t-il à cette cible ? Une résolution qui échoue ou qui traîne est un NON. */
export async function meneA(domaine: string, cible: string, resoudre: (nom: string) => Promise<string[]> = resolveCname): Promise<boolean> {
  let minuterie: NodeJS.Timeout | undefined;
  try {
    const noms = await Promise.race([
      resoudre(domaine),
      new Promise<string[]>((fin) => { minuterie = setTimeout(() => { fin([]); }, DELAI_MS); }),
    ]);
    return noms.some((n) => n.toLowerCase().replace(/\.$/, '') === cible);
  } catch {
    return false;
  } finally {
    clearTimeout(minuterie);
  }
}
