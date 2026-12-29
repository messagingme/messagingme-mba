import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { EVENEMENTS_IA, EVENEMENT_MESSAGE_RECU, type FiltreIa } from '../evenements/abonnements-ia';
import type { PgAbonnementsIaStore } from '../evenements/abonnements-ia.pg';
import type { IssueAppel } from '../evenements/envoi';
import { ENTETE_ABONNEMENT_IA } from '../evenements/envoi';
import { enTetesSignes } from '../evenements/signature';
import { estUuid } from '../http/scope';
import { urlRecuperable } from '../lib/page-distante';

/**
 * LES ÉVÉNEMENTS MCP (`events/list`, `events/subscribe`, `events/unsubscribe`, plan `2026-12-28-evenements-mcp.md`) : une IA
 * connectée donne une adresse, et chaque message reçu y part. La forme est celle que ChatGPT lit
 * (developers.openai.com/plugins/build/mcp-events, relue le 2026-12-28).
 *
 * 🔴 UNE PERSONNE, JAMAIS UNE CLÉ : l'abonnement vit et meurt avec l'autorisation OAuth de l'admin qui l'a demandé. Une clé
 * d'API a déjà les webhooks sortants.
 * 🔴 RIEN NE PART AVANT LE DÉFI. L'adresse reçoit un aléa signé et doit le rendre : une adresse qui n'attend pas nos
 * messages ne reçoit jamais ceux d'un client. Le défi se rejoue à chaque renouvellement (une fois par semaine) : aucun
 * cache à tenir, et une adresse abandonnée tombe d'elle-même.
 */

/**
 * Où l'abonnement est ouvert, il se dit AVANT l'attente : dans les instructions, et en tête de `wait_for_messages`. Essai réel du
 * 2026-12-29 : à « préviens-moi dès qu'un client m'écrit », ChatGPT ouvrait une attente, qui s'arrête avec la conversation.
 * « If this client handles MCP events » : Claude n'en a pas, et garde l'attente.
 */
export const ATTENTE_SEULE_INSTRUCTION = 'To be told when a customer writes, wait_for_messages waits for the next incoming message: ';
export const ABONNEMENT_DABORD_INSTRUCTION = 'To be told each time a customer writes, even once this chat is closed, subscribe to the '
  + `${EVENEMENT_MESSAGE_RECU} event if this client handles MCP events; otherwise wait_for_messages waits for the next incoming message: `;
export const ABONNEMENT_DABORD_OUTIL = 'Waits while this chat is open, and stops with it. To notify someone each time a customer writes, '
  + `subscribe to the ${EVENEMENT_MESSAGE_RECU} event instead, if this client handles MCP events. `;

/** Combien de temps un abonnement vit sans être renouvelé : ce que l'IA demande (`ttlMs`), entre ces bornes. */
export const DUREE_DEFAUT_MS = 7 * 24 * 60 * 60_000;
export const DUREE_MIN_MS = 60 * 60_000;
export const DUREE_MAX_MS = 30 * 24 * 60 * 60_000;
/** Combien de temps l'ancien secret signe encore, quand l'IA en donne un nouveau en renouvelant. */
export const CHEVAUCHEMENT_SECRET_MS = 10 * 60_000;

/** Les codes d'erreur de la norme (SEP-3415), sauf celui du défi, que ChatGPT attend en -32015. */
export const ERREUR_EVENEMENTS = {
  PARAMS: -32602, DEFI: -32015, INCONNU: -32023, INTERDIT: -32024, LIMITE: -32025, NON_PRIS_EN_CHARGE: -32026,
} as const;

/** Un refus rendu à l'IA, en erreur JSON-RPC : la phrase se lit, `data.reason` se traite. */
export class RefusEvenement extends Error {
  constructor(readonly code: number, message: string, readonly data?: { reason: string }) {
    super(message);
    this.name = 'RefusEvenement';
  }
}

export interface DepsAbonnementsIa {
  /** L'interrupteur `MCP_EVENEMENTS_ESPACES` : l'espace est-il ouvert à cette fonction ? */
  ouvertA(tenantId: string): boolean;
  abonnements: Pick<PgAbonnementsIaStore, 'lire' | 'compter' | 'poser' | 'retirer'>;
  chiffrementPret: boolean;
  chiffrer(clair: string): string;
  dechiffrer(chiffre: string): string;
  /** `appelProduction` : HTTPS, adresse publique vérifiée à la connexion, aucune redirection, dix secondes. */
  appeler(o: { url: string; corps: string; enTetes: Record<string, string> }): Promise<IssueAppel>;
  /** Le cache de l'émetteur : un premier abonnement est servi tout de suite par ce que l'API émet, en une minute par le worker. */
  invaliderCache(): void;
  maintenant?: () => Date;
}

export interface DemandeEvenements {
  tenantId: string;
  personne: { userId: string; autorisationId: string };
  /** Le nombre d'abonnements de l'offre, `null` = sans limite. */
  limite: number | null;
  /** 🔴 Filtrée sur l'espace. */
  conversationConnue(conversationId: string): Promise<boolean>;
}

/** Ce que rend une méthode ; `trace` : le geste à écrire au journal de l'espace, absent quand rien n'a changé. */
export interface ReponseEvenements { resultat: Record<string, unknown>; trace?: 'events/subscribe' | 'events/unsubscribe' }

const cible = z.object({
  name: z.string().max(200),
  arguments: z.record(z.string(), z.unknown()).nullish(),
  delivery: z.object({ mode: z.string().max(50), url: z.string().min(1).max(2048), secret: z.string().max(200).optional() }),
  ttlMs: z.number().positive().nullable().optional(),
});

/** `whsec_` puis 24 à 64 octets en base64 : la règle du protocole, celle de notre signature (`src/evenements/signature.ts`). */
function secretValide(secret: string | undefined): secret is string {
  const m = /^whsec_([A-Za-z0-9+/]+={0,2})$/.exec(secret ?? '');
  const octets = m === null ? 0 : Buffer.from(m[1]!, 'base64').length;
  return octets >= 24 && octets <= 64;
}

interface Cible { name: string; url: string; secret: string | undefined; ttlMs: number | null | undefined; filtre: FiltreIa }

function lireCible(params: unknown): Cible {
  const lu = cible.safeParse(params ?? {});
  if (!lu.success) {
    const i = lu.error.issues[0];
    throw new RefusEvenement(ERREUR_EVENEMENTS.PARAMS, `paramètre invalide : ${i ? `${i.path.join('.') || 'params'} (${i.message})` : 'forme inattendue'}`);
  }
  const { name, delivery, ttlMs } = lu.data;
  if (name !== EVENEMENT_MESSAGE_RECU) throw new RefusEvenement(ERREUR_EVENEMENTS.INCONNU, `événement inconnu : ${name}`);
  if (delivery.mode !== 'webhook') throw new RefusEvenement(ERREUR_EVENEMENTS.NON_PRIS_EN_CHARGE, 'delivery.mode : seul « webhook » est servi');
  // Une clé hors du schéma annoncé est refusée, jamais ignorée : un filtre jeté élargirait ce que l'IA reçoit.
  const { conversation_id: conversationId, ...reste } = lu.data.arguments ?? {};
  const inconnues = Object.keys(reste);
  if (inconnues.length > 0) throw new RefusEvenement(ERREUR_EVENEMENTS.PARAMS, `arguments : ${inconnues.join(', ')} inconnu (seul conversation_id est accepté)`);
  if (conversationId !== undefined && !estUuid(conversationId)) throw new RefusEvenement(ERREUR_EVENEMENTS.PARAMS, 'arguments.conversation_id : l’identifiant d’une conversation est attendu');
  return {
    name, url: delivery.url, secret: delivery.secret, ttlMs,
    filtre: conversationId === undefined ? {} : { conversation_id: (conversationId as string).toLowerCase() },
  };
}

/**
 * L'identifiant d'un abonnement, DÉRIVÉ du compte, de l'adresse, de l'événement et du filtre : redemandé à l'identique, il
 * retombe sur sa ligne au lieu d'en faire une seconde. La PERSONNE et non son autorisation : une IA reconnectée garde ses
 * abonnements au lieu de les doubler. Rendu en UUID (version 8), la forme de la clé primaire.
 */
export function idAbonnement(tenantId: string, userId: string, c: Pick<Cible, 'name' | 'url' | 'filtre'>): string {
  const h = createHash('sha256').update(JSON.stringify([tenantId, userId, c.url, c.name, c.filtre.conversation_id ?? null])).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Le défi : l'adresse doit rendre l'aléa. Lève sinon. */
async function defier(deps: DepsAbonnementsIa, id: string, url: string, secret: string): Promise<void> {
  const challenge = randomBytes(32).toString('base64url');
  const corps = JSON.stringify({ type: 'verification', challenge });
  const signes = enTetesSignes({ secrets: [secret], id: `msg_verification_${randomUUID()}`, maintenant: deps.maintenant?.() ?? new Date(), corps });
  const issue = await deps.appeler({ url, corps, enTetes: { ...signes, [ENTETE_ABONNEMENT_IA]: id } });
  if (!issue.livre) {
    const reason = issue.delaiDepasse === true ? 'timeout' : issue.code === null ? 'unreachable' : 'challenge_failed';
    throw new RefusEvenement(ERREUR_EVENEMENTS.DEFI, `l’adresse n’a pas répondu au défi (${issue.code ?? issue.extrait})`, { reason });
  }
  let rendu: unknown;
  try {
    rendu = (JSON.parse(issue.extrait) as { challenge?: unknown } | null)?.challenge;
  } catch {
    rendu = undefined;
  }
  const attendu = Buffer.from(challenge);
  const recu = Buffer.from(typeof rendu === 'string' ? rendu : '');
  if (recu.length !== attendu.length || !timingSafeEqual(recu, attendu)) {
    throw new RefusEvenement(ERREUR_EVENEMENTS.DEFI, 'l’adresse n’a pas rendu l’aléa du défi', { reason: 'challenge_failed' });
  }
}

/** La durée accordée : jamais plus que demandé, sauf sous la durée minimale. `null` (sans fin) reçoit la plus longue. */
export function dureeAccordee(ttlMs: number | null | undefined): number {
  if (ttlMs === null) return DUREE_MAX_MS;
  return Math.min(Math.max(ttlMs ?? DUREE_DEFAUT_MS, DUREE_MIN_MS), DUREE_MAX_MS);
}

async function abonner(deps: DepsAbonnementsIa, d: DemandeEvenements, params: unknown): Promise<ReponseEvenements> {
  const c = lireCible(params);
  if (!c.url.startsWith('https://') || !urlRecuperable(c.url)) {
    throw new RefusEvenement(ERREUR_EVENEMENTS.PARAMS, 'delivery.url : une adresse https joignable depuis Internet est attendue');
  }
  const { secret } = c;
  if (!secretValide(secret)) throw new RefusEvenement(ERREUR_EVENEMENTS.PARAMS, 'delivery.secret : whsec_ suivi de 24 à 64 octets en base64');
  if (!deps.chiffrementPret) throw new RefusEvenement(ERREUR_EVENEMENTS.INTERDIT, 'le chiffrement des secrets n’est pas configuré sur cette instance');
  if (c.filtre.conversation_id !== undefined && !(await d.conversationConnue(c.filtre.conversation_id))) {
    throw new RefusEvenement(ERREUR_EVENEMENTS.INCONNU, 'conversation inconnue dans cet espace');
  }
  const id = idAbonnement(d.tenantId, d.personne.userId, c);
  if (d.limite !== null && (await deps.abonnements.compter(d.tenantId, id)) >= d.limite) {
    throw new RefusEvenement(ERREUR_EVENEMENTS.LIMITE, `limite de ${d.limite} abonnements actifs atteinte pour cet espace`);
  }
  await defier(deps, id, c.url, secret);

  const maintenant = (deps.maintenant?.() ?? new Date()).getTime();
  const enPlace = await deps.abonnements.lire(d.tenantId, id);
  const change = enPlace !== null && deps.dechiffrer(enPlace.secretChiffre) !== secret;
  const expireLe = new Date(maintenant + dureeAccordee(c.ttlMs));
  const pose = await deps.abonnements.poser(d.tenantId, {
    id, autorisationId: d.personne.autorisationId, url: c.url, evenement: c.name, filtre: { ...c.filtre }, secretChiffre: deps.chiffrer(secret),
    precedent: change ? { secretChiffre: enPlace.secretChiffre, jusqua: new Date(maintenant + CHEVAUCHEMENT_SECRET_MS) } : null, expireLe,
  });
  if (!pose) throw new RefusEvenement(ERREUR_EVENEMENTS.INTERDIT, 'cette connexion vient d’être révoquée : aucun abonnement n’a été posé');
  deps.invaliderCache();
  return {
    resultat: { id, refreshBefore: expireLe.toISOString(), cursor: null, truncated: false },
    ...(enPlace === null ? { trace: 'events/subscribe' as const } : {}),
  };
}

/** Idempotent : résilier ce qui n'existe pas (ou plus) rend le même succès vide. */
async function resilier(deps: DepsAbonnementsIa, d: DemandeEvenements, params: unknown): Promise<ReponseEvenements> {
  const retire = await deps.abonnements.retirer(d.tenantId, idAbonnement(d.tenantId, d.personne.userId, lireCible(params)));
  if (retire) deps.invaliderCache();
  return { resultat: {}, ...(retire ? { trace: 'events/unsubscribe' as const } : {}) };
}

export const METHODES_EVENEMENTS = ['events/list', 'events/subscribe', 'events/unsubscribe'] as const;
export type MethodeEvenements = (typeof METHODES_EVENEMENTS)[number];

/** Une méthode `events/*` d'un espace ouvert. Lève `RefusEvenement`. */
export async function traiterEvenements(deps: DepsAbonnementsIa, d: DemandeEvenements, methode: MethodeEvenements, params: unknown): Promise<ReponseEvenements> {
  switch (methode) {
    case 'events/list': return { resultat: { events: EVENEMENTS_IA } };
    case 'events/subscribe': return abonner(deps, d, params);
    case 'events/unsubscribe': return resilier(deps, d, params);
  }
}
