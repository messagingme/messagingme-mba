import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { auteurOps, type PreHandler } from '../auth/middleware';
import { journaliser } from '../lib/journal';
import { marqueDuLogo } from '../propositions/fichiers';
import { documentSchema, identiteSchema, reglagesSchema } from '../propositions/reglages';
import type { Propositions } from '../propositions/service';
import type { DocumentRssi, PageProposition } from '../propositions/store.pg';
import { octetsDepuisDataUrl } from '../rcs/image';
import { DOCUMENT_RSSI_MAX, LOGO_MAX } from '../../web/lib/partage/proposition';
import { estUuid } from './scope';

/**
 * L'ONGLET « PAGES DEVIS » DE `/ops` (plan `docs/superpowers/plans/2026-12-22-pages-devis.md`) : l'équipe crée une page de
 * proposition, la règle, la met en ligne et donne son mot de passe. Même session d'exploitation que le reste de `/ops`.
 * 🔴 Le mot de passe ne sort que par sa route et par la mise en ligne : ni la liste, ni la page, ni le journal ne le portent.
 * Les fichiers (le logo d'une page, les documents RSSI communs à toutes) arrivent en data URL, et leurs octets font foi.
 */
const version = z.number().int().min(1).max(2_147_483_647);
const creation = identiteSchema.extend({ depuis: z.uuid().nullable() });
const enregistrement = identiteSchema.extend({ version, reglages: reglagesSchema });
const miseEnLigne = z.strictObject({ version });
const recherche = z.strictObject({ site: identiteSchema.shape.site.pipe(z.string('une adresse de site')) });
const depot = z.strictObject({ fichier: z.string() });
const ajout = documentSchema.extend({ fichier: z.string() });
const modification = ajout.partial();
/** Un fichier en base64 pèse un tiers de plus, et la phrase d'un refus vaut mieux qu'un corps coupé : un peu au-delà. */
const corpsDe = (max: number) => Math.ceil(max * 1.4) + 1024;

const REFUS = {
  inconnue: [404, 'page inconnue'],
  source_inconnue: [404, 'la page de départ n’existe plus'],
  version: [409, 'quelqu’un a modifié cette page depuis que vous l’avez ouverte : rechargez-la'],
  adresse_prise: [409, 'cette adresse est déjà prise par une autre page'],
  adresse_figee: [422, 'l’adresse d’une page déjà mise en ligne ne change plus : son client l’a reçue. Pour un autre client, créez une page à partir de celle-ci'],
  incomplete: [422, 'il manque des réglages pour montrer cette page à un client'],
  aucun_logo: [422, 'aucun logo trouvé sur ce site : déposez-en un'],
  logo_absent: [404, 'cette page n’a pas de logo'],
  pas_une_image: [422, 'ce fichier n’est pas une image : un PNG, un JPEG, un SVG, un WebP ou un GIF'],
  logo_trop_lourd: [422, 'ce logo est trop lourd : 300 Ko au plus'],
  document_inconnu: [404, 'ce document n’existe plus'],
  pas_un_pdf: [422, 'ce fichier n’est pas un PDF'],
  document_trop_lourd: [422, 'ce PDF est trop lourd : 10 Mo au plus'],
  stockage_absent: [503, 'le stockage des fichiers n’est pas réglé sur ce serveur'],
  stockage_en_panne: [502, 'le stockage des fichiers ne répond pas : réessayez dans un instant'],
} as const;

const refuser = (reply: FastifyReply, r: { issue: keyof typeof REFUS; manques?: string[] }) => {
  const [code, error] = REFUS[r.issue];
  return reply.code(code).send({ error, code: r.issue, ...(r.manques ? { manques: r.manques } : {}) });
};

const invalide = (reply: FastifyReply, erreur: z.ZodError) => reply.code(400).send({
  error: erreur.issues.slice(0, 5).map((i) => `${i.path.join('.') || '(corps)'} : ${i.message}`).join(' ; '),
});

/** Ce que l'écran reçoit d'une page : qu'elle ait un mot de passe, jamais lequel ; que son client ait réglé quelque chose, pas quoi. */
const vue = ({ motDePasseChiffre, hypotheses, logo, ...page }: PageProposition) => ({
  ...page, aUnMotDePasse: motDePasseChiffre !== null, regleeParLeClient: Object.keys(hypotheses ?? {}).length > 0, logo: marqueDuLogo(logo),
});
const vueDocument = ({ cle: _, ...document }: DocumentRssi) => document;

export function registerOpsPropositions(app: FastifyInstance, propositions: Propositions, garde: PreHandler): void {
  // 🔴 En `onRequest`, avant la lecture du corps : en `preHandler`, un appel anonyme ferait d'abord lire jusqu'à 14 Mo de JSON.
  const opts = { onRequest: garde };
  /** L'identifiant de l'adresse, `null` s'il n'en a pas la forme : la base lèverait, et la page n'existe pas. */
  const idDe = (req: FastifyRequest): string | null => {
    const { id } = req.params as { id: string };
    return estUuid(id) ? id : null;
  };
  const noter = (geste: string, page: { id: string; nom?: string }, par: string) =>
    journaliser('warn', 'ops_proposition', { geste, id: page.id, ...(page.nom ? { nom: page.nom } : {}), par });

  /**
   * La page est enregistrée : son devis suit, dans la même réponse. 🔴 Qu'il n'y arrive pas ne fait pas échouer l'enregistrement,
   * déjà fait : `devis` dit pourquoi, et l'écran propose de réessayer. 🔴 De la page relue après, son devis seulement : un
   * collègue a pu enregistrer pendant ce temps, et sa version, prise pour la nôtre, ferait écraser son travail sans un mot.
   */
  const suivre = async (page: PageProposition) => {
    try {
      const { issue, page: relue } = await propositions.devis.suivre(page.id);
      const { devis, devisAJour, anciensDevis } = relue ?? page;
      return { page: vue({ ...page, devis, devisAJour, anciensDevis }), devis: issue };
    } catch (err) {
      journaliser('error', 'proposition_devis_panne', { id: page.id, err });
      return { page: vue(page), devis: 'panne' as const };
    }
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
    return reply.header('cache-control', 'no-store').send(await suivre(r.page));
  });

  /** « Réessayer » : le devis n'avait pas suivi. */
  app.post('/ops/propositions/:id/devis', opts, async (req, reply) => {
    const id = idDe(req);
    const page = id && await propositions.lire(id);
    return page ? reply.header('cache-control', 'no-store').send(await suivre(page)) : refuser(reply, { issue: 'inconnue' });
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
    return reply.header('cache-control', 'no-store').send({ ...await suivre(r.page), motDePasse: r.motDePasse });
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

  /** Le logo d'une page. Il se range aussitôt, à part du formulaire. */
  const { fichiers } = propositions;
  type SuiteLogo = Awaited<ReturnType<typeof fichiers.trouverLogo | typeof fichiers.deposerLogo>>;
  const repondreLogo = (reply: FastifyReply, r: SuiteLogo, geste: string, par: string) => {
    if (r.issue !== 'ok') return refuser(reply, r);
    noter(geste, r.page, par);
    return reply.send({ page: vue(r.page) });
  };

  app.get('/ops/propositions/:id/logo', opts, async (req, reply) => {
    const id = idDe(req);
    const r = id ? await fichiers.logo(id) : { issue: 'inconnue' as const };
    if (r.issue !== 'ok') return refuser(reply, r.issue === 'inconnue' ? { issue: 'logo_absent' } : r);
    return reply.header('cache-control', 'no-store').header('content-type', r.type).send(r.octets);
  });

  /** Cherché sur le site tel qu'il vient d'être tapé, enregistré ou non. */
  app.post('/ops/propositions/:id/logo', opts, async (req, reply) => {
    const id = idDe(req);
    if (!id) return refuser(reply, { issue: 'inconnue' });
    const lu = recherche.safeParse(req.body);
    if (!lu.success) return invalide(reply, lu.error);
    return repondreLogo(reply, await fichiers.trouverLogo(id, lu.data.site), 'logo_trouve', auteurOps(req));
  });

  app.put('/ops/propositions/:id/logo', { ...opts, bodyLimit: corpsDe(LOGO_MAX) }, async (req, reply) => {
    const id = idDe(req);
    if (!id) return refuser(reply, { issue: 'inconnue' });
    const lu = depot.safeParse(req.body);
    if (!lu.success) return invalide(reply, lu.error);
    return repondreLogo(reply, await fichiers.deposerLogo(id, octetsDepuisDataUrl(lu.data.fichier)), 'logo_depose', auteurOps(req));
  });

  app.delete('/ops/propositions/:id/logo', opts, async (req, reply) => {
    const id = idDe(req);
    return repondreLogo(reply, id ? await fichiers.rangerLogo(id, null) : { issue: 'inconnue' }, 'logo_retire', auteurOps(req));
  });

  /** Les documents RSSI, communs à toutes les pages. */
  type SuiteDocument = Awaited<ReturnType<typeof fichiers.ajouterDocument>>;
  const repondreDocument = (reply: FastifyReply, r: SuiteDocument, geste: string, par: string, statut = 200) => {
    if (r.issue !== 'ok') return refuser(reply, r.issue === 'inconnue' ? { issue: 'document_inconnu' } : r);
    noter(geste, { id: r.document.id, nom: r.document.titre }, par);
    return reply.code(statut).send({ document: vueDocument(r.document) });
  };

  app.get('/ops/propositions/documents', opts, async (_req, reply) =>
    reply.header('cache-control', 'no-store').send({ documents: (await propositions.documents()).map(vueDocument) }));

  app.post('/ops/propositions/documents', { ...opts, bodyLimit: corpsDe(DOCUMENT_RSSI_MAX) }, async (req, reply) => {
    const lu = ajout.safeParse(req.body);
    if (!lu.success) return invalide(reply, lu.error);
    const { fichier, ...champs } = lu.data;
    const par = auteurOps(req);
    return repondreDocument(reply, await fichiers.ajouterDocument(champs, octetsDepuisDataUrl(fichier), par), 'document_ajoute', par, 201);
  });

  app.put('/ops/propositions/documents/:id', { ...opts, bodyLimit: corpsDe(DOCUMENT_RSSI_MAX) }, async (req, reply) => {
    const id = idDe(req);
    if (!id) return refuser(reply, { issue: 'document_inconnu' });
    const lu = modification.safeParse(req.body);
    if (!lu.success) return invalide(reply, lu.error);
    const { fichier, ...champs } = lu.data;
    const par = auteurOps(req);
    const r = await fichiers.modifierDocument(id, champs, fichier === undefined ? undefined : octetsDepuisDataUrl(fichier), par);
    return repondreDocument(reply, r, fichier === undefined ? 'document_modifie' : 'document_remplace', par);
  });

  app.delete('/ops/propositions/documents/:id', opts, async (req, reply) => {
    const id = idDe(req);
    const r = id ? await fichiers.retirerDocument(id) : { issue: 'inconnue' as const };
    if (r.issue !== 'ok') return refuser(reply, r.issue === 'inconnue' ? { issue: 'document_inconnu' } : r);
    noter('document_retire', { id: id! }, auteurOps(req));
    return reply.send({ ok: true });
  });

  app.get('/ops/propositions/documents/:id/pdf', opts, async (req, reply) => {
    const id = idDe(req);
    const r = id ? await fichiers.document(id) : { issue: 'inconnue' as const };
    if (r.issue !== 'ok') return refuser(reply, r.issue === 'inconnue' ? { issue: 'document_inconnu' } : r);
    return reply.header('cache-control', 'no-store').header('content-type', 'application/pdf').header('content-length', r.taille).send(r.flux);
  });
}
