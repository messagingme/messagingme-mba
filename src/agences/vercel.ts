import { z } from 'zod';
import { journaliser } from '../lib/journal';

/**
 * L'ADRESSE D'UNE AGENCE S'OUVRE CHEZ VERCEL (marque blanche, lot 2) : le nom entre dans le projet de la console, qui pose
 * son certificat. Le DNS, lui, est un joker posé une fois. L'hôte est fixe et de confiance : pas de `fetchPublic`.
 */
export interface AccesVercel { jeton: string; projet: string; equipe: string }

const DELAI_MS = 10_000;
const domaine = z.object({ verified: z.boolean(), redirect: z.string().nullish() });
const reglage = z.object({ misconfigured: z.boolean() });

/**
 * `true` quand la console répond sous ce nom : il est dans le projet, vérifié, ET son DNS mène à Vercel (`verified` seul ne le
 * dit pas). Le rejouer sur un nom déjà ouvert rend `true` aussi.
 */
export const ouvrirAdresse = (acces: AccesVercel, nom: string, aller: typeof fetch = fetch): Promise<boolean> => placer(acces, nom, null, aller);

/**
 * `true` quand ce nom RENVOIE vers cet autre, au bord de Vercel : la console n'y sert aucune page, donc aucune session n'y naît.
 * 🔴 Le renvoi se pose dans le MÊME appel que le nom, et se relit dans la réponse : un nom entré sans lui servirait la console.
 * 307, jamais 308 : un navigateur garde un 308 pour toujours, et l'agence peut changer d'adresse.
 */
export const renvoyerAdresse = (acces: AccesVercel, nom: string, vers: string, aller: typeof fetch = fetch): Promise<boolean> => placer(acces, nom, vers, aller);

async function placer(acces: AccesVercel, nom: string, vers: string | null, aller: typeof fetch): Promise<boolean> {
  const fermee = (raison: string, detail: Record<string, unknown> = {}): false => {
    journaliser('error', 'adresse_agence_non_ouverte', { nom, ...(vers === null ? {} : { vers }), raison, ...detail });
    return false;
  };
  if (acces.jeton === '' || acces.projet === '' || acces.equipe === '') return fermee('VERCEL_JETON, VERCEL_PROJET ou VERCEL_EQUIPE vide');
  const appeler = async <T>(forme: z.ZodType<T>, chemin: string, ecrit?: { methode: 'POST' | 'PATCH'; corps: object }): Promise<{ statut: number; lu: T | null }> => {
    const r = await aller(`https://api.vercel.com${chemin}?teamId=${encodeURIComponent(acces.equipe)}`, {
      method: ecrit?.methode ?? 'GET',
      headers: { authorization: `Bearer ${acces.jeton}`, ...(ecrit ? { 'content-type': 'application/json' } : {}) },
      ...(ecrit ? { body: JSON.stringify(ecrit.corps) } : {}),
      signal: AbortSignal.timeout(DELAI_MS),
    });
    const lu = forme.safeParse(await r.json().catch(() => null));
    return { statut: r.status, lu: r.ok && lu.success ? lu.data : null };
  };
  const projet = `/projects/${encodeURIComponent(acces.projet)}/domains`;
  try {
    const enPlace = (d: z.infer<typeof domaine> | null): boolean => d?.verified === true && (vers === null || d.redirect === vers);
    const chemin = `/v9${projet}/${encodeURIComponent(nom)}`;
    const la = (await appeler(domaine, chemin)).lu;
    if (!enPlace(la)) {
      const renvoi = vers === null ? {} : { redirect: vers, redirectStatusCode: 307 };
      // Déjà dans le projet, son renvoi se change sur place ; absent, il y entre avec lui.
      const ecrit = la !== null && vers !== null
        ? await appeler(domaine, chemin, { methode: 'PATCH', corps: renvoi })
        : await appeler(domaine, `/v10${projet}`, { methode: 'POST', corps: { name: nom, ...renvoi } });
      if (!enPlace(ecrit.lu)) return fermee(vers === null ? 'nom refusé ou non vérifié' : 'nom refusé, non vérifié ou sans son renvoi', { statut: ecrit.statut });
    }
    const dns = await appeler(reglage, `/v6/domains/${encodeURIComponent(nom)}/config`);
    return dns.lu?.misconfigured === false || fermee('le DNS ne mène pas à Vercel', { statut: dns.statut });
  } catch (err) {
    return fermee('injoignable', { err });
  }
}

/** Le nom quitte le projet de la console. Jamais d'exception : ce qui reste ouvert n'affiche plus aucune marque. */
export async function fermerAdresse(acces: AccesVercel, nom: string, aller: typeof fetch = fetch): Promise<void> {
  try {
    const r = await aller(`https://api.vercel.com/v9/projects/${encodeURIComponent(acces.projet)}/domains/${encodeURIComponent(nom)}?teamId=${encodeURIComponent(acces.equipe)}`, {
      method: 'DELETE', headers: { authorization: `Bearer ${acces.jeton}` }, signal: AbortSignal.timeout(DELAI_MS),
    });
    if (!r.ok && r.status !== 404) journaliser('error', 'adresse_agence_non_fermee', { nom, statut: r.status });
  } catch (err) {
    journaliser('error', 'adresse_agence_non_fermee', { nom, err });
  }
}
