import type { z } from 'zod';

/**
 * Un service extérieur (la comptabilité, l'annuaire) n'a pas répondu comme attendu : injoignable, en erreur, ou d'une forme
 * inconnue. 🔴 Le message part dans les journaux : il nomme le geste et le statut, jamais le jeton.
 */
export class PanneExterne extends Error {
  constructor(message: string, readonly statut: number | null = null) {
    super(message);
    this.name = 'PanneExterne';
  }
}

/** Envoie, et rend la réponse telle quelle ; une coupure ou un délai dépassé devient une panne. */
export async function envoyer(geste: string, transport: typeof fetch, url: string, options: RequestInit): Promise<Response> {
  try {
    return await transport(url, options);
  } catch (err) {
    throw new PanneExterne(`${geste} : sans réponse (${err instanceof Error ? err.name : 'réseau'})`);
  }
}

/** Le corps d'une réponse réussie, vérifié. Le début du refus d'un service est gardé : c'est lui qui dit quoi corriger. */
export async function lireCorps<T>(geste: string, reponse: Response, schema: z.ZodType<T>): Promise<T> {
  let texte: string;
  try {
    texte = await reponse.text();
  } catch {
    throw new PanneExterne(`${geste} : réponse coupée`, reponse.status);
  }
  if (!reponse.ok) throw new PanneExterne(`${geste} : ${reponse.status} ${texte.slice(0, 300)}`, reponse.status);
  let brut: unknown;
  try {
    brut = JSON.parse(texte);
  } catch {
    throw new PanneExterne(`${geste} : réponse illisible`, reponse.status);
  }
  const lu = schema.safeParse(brut);
  if (!lu.success) throw new PanneExterne(`${geste} : forme inattendue (${lu.error.issues[0]?.path.join('.') ?? ''})`, reponse.status);
  return lu.data;
}
