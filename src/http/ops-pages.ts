import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { auteurOps, type PreHandler } from '../auth/middleware';
import { journaliser } from '../lib/journal';
import type { PgOpsPagesStore } from '../ops/pages.pg';
// Le même seuil que les autres écritures de `/ops` : importé, pas recopié.
import { MIN_NOTE } from './ops';

/**
 * LES PAGES INTERNES DE /ops (2026-12-15, plan `docs/superpowers/plans/2026-12-15-villes-dans-ops.md`) : la ville
 * Scaleway et la poste des e-mails, deux jouets de simulation écrits en artifacts, que Julien retrouve dans l'onglet
 * « Villes » de `/ops`.
 *
 * 🔴 Le dépôt est public, et ces pages portent la facture, des coûts, des noms de clients et le récit des incidents : elles
 * vivent EN BASE (`ops_pages`), jamais dans le dépôt, la vitrine ou le paquet de la console. Seule une session
 * d'exploitation les charge et les lit (même garde que le reste de `/ops`) ; la console les affiche dans un cadre isolé.
 * La liste des pages est fermée ici : une clé inconnue est un 404, jamais une ligne de plus.
 */

export const PAGES_OPS = [
  {
    cle: 'ville-scaleway',
    titre: 'La ville Scaleway',
    resume: 'L’hébergement chez Scaleway comme une ville au feutre : les appels, les files, les workers et les bases, leurs prix, les bancs et les incidents.',
  },
  {
    cle: 'poste-des-emails',
    titre: 'La poste des e-mails',
    resume: 'Les e-mails du produit comme une poste : qui reçoit quoi et quand, les relances, et ce qui se perd quand Resend refuse.',
  },
] as const;

export type ClePageOps = (typeof PAGES_OPS)[number]['cle'];

/** La borne de la base (`ops_pages.html`, migration 0357), pour refuser avant elle avec un message qui dit quoi. */
export const OCTETS_MAX_PAGE = 3_000_000;
/** Le corps JSON d'un chargement : le HTML échappé y prend plus de place que dans la base. */
const LIMITE_CORPS = 5 * 1024 * 1024;

export interface OpsPagesDeps {
  store: Pick<PgOpsPagesStore, 'lister' | 'lire' | 'ecrire'>;
}

const pageDe = (cle: unknown) => PAGES_OPS.find((p) => p.cle === cle) ?? null;

const chargementSchema = z.object({
  html: z.string().min(1),
  note: z.string(),
});

export function registerOpsPages(app: FastifyInstance, deps: OpsPagesDeps, garde: PreHandler): void {
  const opts = { preHandler: garde };

  app.get('/ops/pages', opts, async (_req, reply) => {
    const etats = new Map((await deps.store.lister()).map((e) => [e.cle, e]));
    const pages = PAGES_OPS.map((p) => {
      const e = etats.get(p.cle);
      return {
        ...p,
        chargee: e !== undefined,
        ...(e ? { octets: e.octets, par: e.modifiePar, le: e.modifieLe.toISOString(), note: e.note } : {}),
      };
    });
    return reply.code(200).header('cache-control', 'no-store').send({ pages, octetsMax: OCTETS_MAX_PAGE });
  });

  app.get('/ops/pages/:cle', opts, async (req, reply) => {
    const page = pageDe((req.params as { cle?: unknown }).cle);
    if (page === null) return reply.code(404).send({ error: 'page inconnue' });
    const html = await deps.store.lire(page.cle);
    if (html === null) return reply.code(404).send({ error: 'page pas encore chargée' });
    return reply.code(200).header('cache-control', 'no-store').send({ cle: page.cle, html });
  });

  // 🔴 La garde court en `onRequest`, AVANT la lecture du corps (relecture du lot) : en `preHandler`, un appel anonyme ferait
  // d'abord lire et analyser jusqu'à 5 Mo de JSON, cinq fois le plafond du reste de l'API, avant son 401.
  app.put('/ops/pages/:cle', { onRequest: garde, bodyLimit: LIMITE_CORPS }, async (req, reply) => {
    const page = pageDe((req.params as { cle?: unknown }).cle);
    if (page === null) return reply.code(404).send({ error: 'page inconnue' });
    const lu = chargementSchema.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: 'corps attendu : { html, note }' });
    const note = lu.data.note.trim().slice(0, 500);
    if (note.length < MIN_NOTE) return reply.code(400).send({ error: 'note requise : pourquoi cette version' });
    const html = lu.data.html;
    if (!/^\s*<!doctype html/i.test(html)) return reply.code(400).send({ error: 'un document HTML complet est attendu (il commence par <!DOCTYPE html>)' });
    // Postgres refuse le caractère nul dans un texte (22021) : un refus lisible ici, plutôt qu'une 500.
    if (html.includes('\u0000')) return reply.code(400).send({ error: 'la page contient un caractère nul' });
    const octets = Buffer.byteLength(html, 'utf8');
    if (octets > OCTETS_MAX_PAGE) return reply.code(413).send({ error: `page trop lourde : ${octets} octets, ${OCTETS_MAX_PAGE} au plus` });
    const par = auteurOps(req);
    await deps.store.ecrire(page.cle, html, note, par);
    journaliser('warn', 'ops_page_chargee', { cle: page.cle, octets, par, note, at: new Date().toISOString() });
    return reply.code(200).send({ ok: true, octets });
  });
}
