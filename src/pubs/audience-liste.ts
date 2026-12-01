import { createHash } from 'node:crypto';
import { z } from 'zod';

/**
 * LES AUDIENCES PERSONNALISÉES DE META CONSTRUITES DEPUIS UN SEGMENT DE CONTACTS (lot 1 du plan
 * docs/superpowers/plans/2026-12-01-audiences-meta-depuis-segment.md).
 *
 * Ce fichier ne fait AUCUN appel et ne lit aucune base : il porte les décisions pures de la poussée, pour qu'elles
 * soient exercées sans Meta ni Postgres. Les appels vivent dans `MetaPubsCreationClient`, le travail de file dans
 * `src/pubs/audience-poussee.ts`, les lectures dans `src/pubs/audiences.pg.ts`.
 */

export const FILE_AUDIENCE_PUSH = 'audience-push';

/**
 * Combien d'empreintes par appel à `/users`. Mesuré le 2026-12-01 sur notre compte publicitaire : 1, 1 000, 5 000 et
 * 20 000 passent tous, `num_received` exact et zéro rejet. On s'en tient à 10 000, le chiffre que la documentation de
 * Meta cite pour ses propres outils : la marge ne coûte rien, et un plafond non documenté peut bouger sans préavis.
 */
export const EMPREINTES_PAR_APPEL = 10_000;

/**
 * Le job de la file : UNE audience de notre table, dont le travail pousse un paquet puis se réenfile tant qu'il reste
 * des contacts. Aucun compteur de tentative ici : les réessais sont ceux de pg-boss (`retryLimit`, `retryBackoff`),
 * et un refus définitif de Meta marque l'audience `echec` sans relancer.
 */
export const jobAudienceSchema = z.object({ audiencePubId: z.uuid() });
export type JobAudience = z.infer<typeof jobAudienceSchema>;

/**
 * Le numéro tel que Meta veut le hacher : les chiffres, indicatif pays compris, sans `+` ni séparateur. 🔴 POINT DE
 * PASSAGE UNIQUE. Deux normalisations différentes produisent deux empreintes différentes du même numéro, donc une
 * audience qui ne correspond à personne, et RIEN ne le signale : ni erreur, ni rejet, Meta compte les lignes reçues et
 * s'arrête là. Rend `null` pour ce qui ne peut pas être un numéro international (une fiche sans numéro, un reste de
 * saisie), que l'appelant écarte au lieu de pousser du bruit.
 */
export function numeroPourMeta(brut: string | null | undefined): string | null {
  if (typeof brut !== 'string') return null;
  const chiffres = brut.replace(/[^0-9]/g, '');
  // Les numéros internationaux font de 8 à 15 chiffres (E.164 plafonne à 15, indicatif compris).
  return chiffres.length >= 8 && chiffres.length <= 15 ? chiffres : null;
}

/** L'empreinte SHA-256 hexadécimale minuscule d'un numéro déjà normalisé, le format que `PHONE_SHA256` attend. */
export function empreinteNumero(normalise: string): string {
  return createHash('sha256').update(normalise).digest('hex');
}

/**
 * Les empreintes d'une liste de numéros bruts : les numéros illisibles sont écartés, et les doublons aussi (deux
 * fiches peuvent porter le même numéro, et Meta compterait deux lignes reçues pour une seule personne).
 */
export function empreintesDe(bruts: readonly (string | null | undefined)[]): string[] {
  const vues = new Set<string>();
  for (const brut of bruts) {
    const normalise = numeroPourMeta(brut);
    if (normalise !== null) vues.add(empreinteNumero(normalise));
  }
  return [...vues];
}

/**
 * Un refus que réessayer ne changera pas : un 4xx de Meta autre que 429 (jeton sans droit d'écriture sur le compte,
 * Conditions des audiences non acceptées par le portefeuille du client, audience disparue). Mesuré le 2026-12-01 :
 * notre portefeuille passe ; un compte publicitaire PARTAGÉ par un client peut ne nous donner qu'une lecture, et c'est
 * précisément ce cas qui doit devenir un message, pas cinq réessais.
 */
export function refusDefinitif(statut: number): boolean {
  return statut >= 400 && statut < 500 && statut !== 429;
}
