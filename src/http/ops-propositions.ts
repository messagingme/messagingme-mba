import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { auteurOps, type PreHandler } from '../auth/middleware';
import { journaliser } from '../lib/journal';
import { identiteSchema, reglagesSchema } from '../propositions/reglages';
import type { Propositions } from '../propositions/service';
import type { PageProposition } from '../propositions/store.pg';
import { estUuid } from './scope';

/**
 * L'ONGLET « PAGES DEVIS » DE `/ops` (plan `docs/superpowers/plans/2026-12-22-pages-devis.md`) : l'équipe crée une page de
 * proposition, la règle, la met en ligne et donne son mot de passe. Même session d'exploitation que le reste de `/ops`.
 * 🔴 Le mot de passe ne sort que par sa route et par la mise en ligne : ni la liste, ni la page, ni le journal ne le portent.
 */
const version = z.number().int().min(1).max(2_147_483_647);
const creation = identiteSchema.extend({ depuis: z.uuid().nullable() });
const enregistrement = identiteSchema.extend({ version, reglages: reglagesSchema });
const miseEnLigne = z.strictObject({ version });

const REFUS = {
  inconnue: [404, 'page inconnue'],
  source_inconnue: [404, 'la page de départ n’existe plus'],
  version: [409, 'quelqu’un a modifié cette page depuis que vous l’avez ouverte : rechargez-la'],
  adresse_prise: [409, 'cette adresse est déjà prise par une autre page'],
  adresse_figee: [422, 'l’adresse d’une page déjà mise en ligne ne change plus : son client l’a reçue. Pour un autre client, créez une page à partir de celle-ci'],
  incomplete: [422, 'il manque des réglages pour montrer cette page à un client'],
} as const;

const refuser = (reply: FastifyReply, r: { issue: keyof typeof REFUS; manques?: string[] }) => {
  const [code, error] = REFUS[r.issue];
  return reply.code(code).send({ error, code: r.issue, ...(r.manques ? { manques: r.manques } : {}) });
};

const invalide = (reply: FastifyReply, erreur: z.ZodError) => reply.code(400).send({
  error: erreur.issues.slice(0, 5).map((i) => `${i.path.join('.') || '(corps)'} : ${i.message}`).join(' ; '),
});

/** Ce que l'écran reçoit d'une page : qu'elle ait un mot de passe, jamais lequel ; que son client ait réglé quelque chose, pas quoi. */
const vue = ({ motDePasseChiffre, hypotheses, ...page }: PageProposition) => ({
  ...page, aUnMotDePasse: motDePasseChiffre !== null, regleeParLeClient: Object.keys(hypotheses ?? {}).length > 0,
});

export function registerOpsPropositions(app: FastifyInstance, propositions: Propositions, garde: PreHandler): void {
  const opts = { preHandler: garde };
  /** L'identifiant de l'adresse, `null` s'il n'en a pas la forme : la base lèverait, et la page n'existe pas. */
  const idDe = (req: FastifyRequest): string | null => {
    const { id } = req.params as { id: string };
    return estUuid(id) ? id : null;
  };
  const noter = (geste: string, page: { id: string; nom?: string }, par: string) =>
    journaliser('warn', 'ops_proposition', { geste, id: page.id, ...(page.nom ? { nom: page.nom } : {}), par });

  /**
   * La page est enregistrée : son devis suit, dans la même réponse. 🔴 Qu'il n'y arrive pas ne fait pas échouer l'enregistrement,
   * déjà fait : `devis` dit pourquoi, et l'écran propose de réessayer.
   */
  const suivre = async (reply: FastifyReply, page: PageProposition) => {
    const r = await propositions.devis.suivre(page.id);
    return reply.header('cache-control', 'no-store').send({ page: vue(r.page ?? page), devis: r.issue });
  };

  app.get('/ops/propositions', opts, async (_req, reply) =>
    reply.header('cache-control', 'no-store').send({ pages: await propositions.lister() }));

  app.post('/ops/propositions', opts, async (req, reply) => {
    const lu = creation.safeParse(req.body);
    if (!lu.success) return invalide(reply, lu.error);
    const { depuis, ...identite } = lu.data;
    const par = auteurOps(req);
    const r = await propositions.creer(identite, depuis, par);
    if (r.issue !== 'ok') return refuser(reply, r);
    noter('creee', r.page, par);
    return reply.code(201).send({ page: vue(r.page) });
  });

  app.get('/ops/propositions/:id', opts, async (req, reply) => {
    const id = idDe(req);
    const page = id && await propositions.lire(id);
    return page ? reply.header('cache-control', 'no-store').send({ page: vue(await propositions.devis.relire(page)) }) : refuser(reply, { issue: 'inconnue' });
  });

  app.put('/ops/propositions/:id', opts, async (req, reply) => {
    const id = idDe(req);
    if (!id) return refuser(reply, { issue: 'inconnue' });
    const lu = enregistrement.safeParse(req.body);
    if (!lu.success) return invalide(reply, lu.error);
    const { version: lue, ...champs } = lu.data;
    const par = auteurOps(req);
    const r = await propositions.enregistrer(id, lue, champs, par);
    if (r.issue !== 'ok') return refuser(reply, r);
    noter('enregistree', r.page, par);
    return suivre(reply, r.page);
  });

  /** « Réessayer » : le devis n'avait pas suivi. */
  app.post('/ops/propositions/:id/devis', opts, async (req, reply) => {
    const id = idDe(req);
    const page = id && await propositions.lire(id);
    return page ? suivre(reply, page) : refuser(reply, { issue: 'inconnue' });
  });

  app.post('/ops/propositions/:id/mise-en-ligne', opts, async (req, reply) => {
    const id = idDe(req);
    if (!id) return refuser(reply, { issue: 'inconnue' });
    const lu = miseEnLigne.safeParse(req.body);
    if (!lu.success) return invalide(reply, lu.error);
    const par = auteurOps(req);
    const r = await propositions.mettreEnLigne(id, lu.data.version, par);
    if (r.issue !== 'ok') return refuser(reply, r);
    noter('mise_en_ligne', r.page, par);
    const { page, issue } = await propositions.devis.suivre(id);
    return reply.header('cache-control', 'no-store').send({ page: vue(page ?? r.page), motDePasse: r.motDePasse, devis: issue });
  });

  app.post('/ops/propositions/:id/archive', opts, async (req, reply) => {
    const id = idDe(req);
    const par = auteurOps(req);
    const page = id && await propositions.archiver(id, par);
    if (!page) return refuser(reply, { issue: 'inconnue' });
    noter('archivee', page, par);
    return reply.send({ page: vue(page) });
  });

  app.get('/ops/propositions/:id/mot-de-passe', opts, async (req, reply) => {
    const id = idDe(req);
    const motDePasse = id && await propositions.motDePasse(id);
    if (!id || !motDePasse) return refuser(reply, { issue: 'inconnue' });
    noter('mot_de_passe_lu', { id }, auteurOps(req));
    return reply.header('cache-control', 'no-store').send({ motDePasse });
  });

  app.post('/ops/propositions/:id/mot-de-passe', opts, async (req, reply) => {
    const id = idDe(req);
    const par = auteurOps(req);
    const motDePasse = id && await propositions.changerMotDePasse(id, par);
    if (!id || !motDePasse) return refuser(reply, { issue: 'inconnue' });
    noter('mot_de_passe_change', { id }, par);
    return reply.header('cache-control', 'no-store').send({ motDePasse });
  });
}
