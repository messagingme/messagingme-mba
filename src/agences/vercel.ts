import { z } from 'zod';
import { journaliser } from '../lib/journal';

/**
 * L'ADRESSE D'UNE AGENCE S'OUVRE CHEZ VERCEL (marque blanche, lot 2) : le nom entre dans le projet de la console, qui pose
 * son certificat. Le DNS, lui, est un joker posé une fois. L'hôte est fixe et de confiance : pas de `fetchPublic`.
 */
export interface AccesVercel { jeton: string; projet: string; equipe: string }

const DELAI_MS = 10_000;
const domaine = z.object({ verified: z.boolean() });
const reglage = z.object({ misconfigured: z.boolean() });

/**
 * `true` quand la console répond sous ce nom : il est dans le projet, vérifié, ET son DNS mène à Vercel (`verified` seul ne le
 * dit pas). Le rejouer sur un nom déjà ouvert rend `true` aussi.
 */
export async function ouvrirAdresse(acces: AccesVercel, nom: string, aller: typeof fetch = fetch): Promise<boolean> {
  const fermee = (raison: string, detail: Record<string, unknown> = {}): false => {
    journaliser('error', 'adresse_agence_non_ouverte', { nom, raison, ...detail });
    return false;
  };
  if (acces.jeton === '' || acces.projet === '' || acces.equipe === '') return fermee('VERCEL_JETON, VERCEL_PROJET ou VERCEL_EQUIPE vide');
  const appeler = async <T>(forme: z.ZodType<T>, chemin: string, ajout?: object): Promise<{ statut: number; lu: T | null }> => {
    const r = await aller(`https://api.vercel.com${chemin}?teamId=${encodeURIComponent(acces.equipe)}`, {
      method: ajout ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${acces.jeton}`, ...(ajout ? { 'content-type': 'application/json' } : {}) },
      ...(ajout ? { body: JSON.stringify(ajout) } : {}),
      signal: AbortSignal.timeout(DELAI_MS),
    });
    const lu = forme.safeParse(await r.json().catch(() => null));
    return { statut: r.status, lu: r.ok && lu.success ? lu.data : null };
  };
  const projet = `/projects/${encodeURIComponent(acces.projet)}/domains`;
  try {
    if (!(await appeler(domaine, `/v9${projet}/${encodeURIComponent(nom)}`)).lu?.verified) {
      const ajout = await appeler(domaine, `/v10${projet}`, { name: nom });
      if (!ajout.lu?.verified) return fermee('nom refusé ou non vérifié', { statut: ajout.statut });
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
