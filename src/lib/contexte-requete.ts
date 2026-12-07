import { AsyncLocalStorage } from 'node:async_hooks';
import { isIP } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { ipIndicative } from '../ops/tentatives';

/**
 * D'OÙ ET PAR OÙ VIENT LA REQUÊTE EN COURS, pour le journal d'audit (lot J1 du plan
 * `docs/superpowers/plans/2026-12-07-journal-audit-complet.md`). Posé une fois, au premier crochet de chaque requête
 * (`poserContexteRequete`, `src/server.ts`), et lu par `PgAuditStore.record` : aucun des appelants du journal n'a à
 * le transporter. Hors requête (workers, balayages), le canal vaut `systeme` et l'origine est vide.
 */
export type Canal = 'console' | 'api' | 'mcp' | 'ops' | 'systeme';

export interface ContexteRequete {
  /** L'adresse du client : celle que Cloudflare a vue. `null` si elle n'est pas une adresse IP valide. */
  ip: string | null;
  /** Le navigateur ou le client HTTP, borné : la colonne en base refuse au-delà. */
  agentUtilisateur: string | null;
  canal: Canal;
}

export const MAX_AGENT_UTILISATEUR = 400;

const HORS_REQUETE: ContexteRequete = Object.freeze({ ip: null, agentUtilisateur: null, canal: 'systeme' });

const stockage = new AsyncLocalStorage<ContexteRequete>();

export function contexteRequete(): ContexteRequete {
  return stockage.getStore() ?? HORS_REQUETE;
}

/**
 * Le canal se lit sur le chemin, par une LISTE BLANCHE : l'origine n'est gardée que là où agit un UTILISATEUR (la console,
 * l'API d'un client, Claude, l'exploitation). 🔴 Tout le reste compte pour le système, sans IP ni navigateur : les routes
 * publiques (vitrine, liens `/r` `/f` `/m`, webhooks entrants `/w`, Shopify, WooCommerce, Calendly, HubSpot, RCS) sont
 * appelées par des machines ou par les CONTACTS d'un client, dont l'IP n'a rien à faire dans le journal (relecture du
 * lot J1 : le formulaire du livre blanc y aurait écrit celle d'un prospect, pour 12 mois). Un chemin neuf est donc
 * « système » tant qu'on ne l'a pas ajouté ici.
 */
export function canalDuChemin(url: string): Canal {
  const chemin = url.split('?')[0] ?? '';
  const sous = (prefixe: string): boolean => chemin === prefixe || chemin.startsWith(`${prefixe}/`);
  if (sous('/tenants') || sous('/auth') || sous('/oauth/authorize') || sous('/oauth/consentement')) return 'console';
  if (sous('/v1')) return 'api';
  if (sous('/mcp')) return 'mcp';
  if (sous('/ops')) return 'ops';
  return 'systeme';
}

export function contexteDe(req: { ip: string; url: string; headers: Record<string, unknown> }): ContexteRequete {
  const canal = canalDuChemin(req.url);
  if (canal === 'systeme') return HORS_REQUETE;
  const ip = ipIndicative(req);
  const ua = req.headers['user-agent'];
  const brut = Array.isArray(ua) ? ua[0] : ua;
  return {
    // Une valeur qui n'est pas une adresse ferait échouer l'insertion (`inet`) : la ligne d'audit serait perdue.
    ip: isIP(ip) !== 0 ? ip : null,
    agentUtilisateur: typeof brut === 'string' && brut.trim() !== '' ? brut.trim().slice(0, MAX_AGENT_UTILISATEUR) : null,
    canal,
  };
}

/** Exécute `f` dans le contexte donné : le crochet de requête, et les tests. */
export function avecContexte<T>(contexte: ContexteRequete, f: () => T): T {
  return stockage.run(contexte, f);
}

/**
 * Le crochet `onRequest` : tout ce qui suit dans la requête (gardes, handler, et les écritures « au mieux » lancées sans
 * être attendues) hérite du contexte. `run(..., done)` est la forme que Fastify documente pour `AsyncLocalStorage`.
 */
export function poserContexteRequete(app: FastifyInstance): void {
  app.addHook('onRequest', (req, _reply, done) => {
    stockage.run(contexteDe(req), done);
  });
}
