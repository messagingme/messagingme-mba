import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ClesResolues, avertissementBorne, type RateLimiter } from '../auth/rate-limit';
import type { VerificateurAvecPanne } from '../auth/turnstile';
import { FILE_ENTRANT_SITE, type JobEntrantDuSite } from '../chat-site/entrant';
import { reponseDe, type ContenuDuSite } from '../chat-site/contenu';
import { creerOuvreurDeFichiers, fichierDe, lireNomDeFichier, plageDemandee, pourLePanneau, type DepsFichiers } from '../chat-site/fichiers';
import { lireVisiteur, signerVisiteur, visiteurNe } from '../chat-site/jeton';
import type { PgLectureDuSite } from '../chat-site/lecture.pg';
import { ouvertureAffichable } from '../chat-site/ouverture';
import { ENTETES_DE_L_ESSAI, ENTETES_DU_PANNEAU, PAGE_INDISPONIBLE, pageDeLEssai, pageDuPanneau } from '../chat-site/page';
import { unMessageDePlus, unVisiteurDePlus, type PlafondsDuChat } from '../chat-site/plafonds';
import type { PgContactStore } from '../crm/contact-store.pg';
import type { CompteurDebit } from '../db/debit';
import { enTetesMedia } from '../inbox/media-entrant';
import { cacheCourt } from '../lib/cache-court';
import { journaliser } from '../lib/journal';
import { ipIndicative, reseauDuClient } from '../ops/tentatives';
import type { Queue } from '../queue/queue';
import { ROUTE_ESSAI, ROUTE_PANNEAU } from '../widgets/adresses';
import { presenterWidget, type DepsPresentation } from '../widgets/presentation';
import type { WidgetRow } from '../widgets/store.pg';
import type { WorkflowGraph } from '../workflow/graph';
import { lireReglageDuChat } from '../../web/lib/partage/widgets';
import { CODE_RE } from './widget-public';

/**
 * LA PORTE DU CHAT DU SITE (`docs/superpowers/plans/2026-12-23-live-chat-lot-2-discuter.md`), classe `code-url`. Appelée par le
 * navigateur de n'importe quel visiteur, d'où quatre règles :
 *  1. 🔴 L'espace vient du WIDGET (le code de l'adresse), le visiteur de son JETON signé (`x-chat-jeton`). Jamais du corps.
 *  2. Rien de ce que dit le navigateur n'est cru : une réponse touchée se retrouve dans ce qu'on lui a montré.
 *  3. Elle n'écrit rien dans les fiches ni les conversations : un message part dans la file du worker (`src/chat-site/entrant.ts`), qui
 *     le traite comme un message WhatsApp. Elle seule est tenue par des plafonds et le défi de Cloudflare.
 *  4. Un refus porte un code que le panneau traduit, jamais ce qui l'a causé.
 */
export interface ChatSiteRouteDeps extends DepsPresentation, DepsFichiers {
  /** Le widget d'un code, `null` s'il n'existe pas : c'est lui qui rend l'espace (`PgWidgetStore.parCode`). */
  widgets: { parCode(code: string): Promise<WidgetRow | null> };
  /** Ce widget ouvre-t-il le chat ? La même règle que sa bulle (`widgetPublic.chat`). */
  ouvre(widget: WidgetRow): boolean;
  /** Le graphe d'un scénario de l'espace, pour montrer son premier message à l'ouverture. */
  scenario(tenantId: string, workflowId: string): Promise<WorkflowGraph | null>;
  lecture: Pick<PgLectureDuSite, 'fil' | 'reponseProposee' | 'marquerLus' | 'contenuEnvoye'>;
  contacts: Pick<PgContactStore, 'aUnePlace' | 'findIdByWaId'>;
  queue: Pick<Queue, 'enqueue'>;
  /** Le secret d'où dérivent les signatures du chat (`AUTH_SECRET`). */
  secret: string;
  /** Turnstile, au premier message d'un visiteur ; `null` : pas de défi, les plafonds seuls. */
  defi: { cleDuSite: string; verificateur: VerificateurAvecPanne } | null;
  plafonds: PlafondsDuChat;
  /** Le budget commun des codes jamais vus, pris avant la base (`CODES_INCONNUS_PAR_MINUTE`). */
  budgetInconnus: RateLimiter;
  /** Les relectures d'un visiteur et les lectures d'un fichier, par clé : de quoi arrêter une boucle, jamais un échange. */
  lectures: RateLimiter;
}

/** Un chat ouvert : son widget, et le premier message de son scénario s'il se montre à l'ouverture. */
interface Porte { widget: WidgetRow; ouverture: ContenuDuSite | null }

/** Combien de temps un widget et sa page se gardent dans ce process : la moitié du cache du navigateur, comme sa bulle. */
const DUREE_MS = 30_000;
/** Un jeton plus vieux que ça désigne une fiche déjà née : si elle n'existe plus, c'est qu'on l'a effacée. */
const NAISSANCE_MS = 10 * 60_000;
/** Une relecture revient un peu en arrière : un message écrit avant un autre peut apparaître après lui. */
const RECOUVREMENT_MS = 10_000;

const REFUS = {
  requete: [400, 'message illisible'],
  defi: [403, 'la vérification anti-robot n’a pas abouti'],
  indisponible: [404, 'ce chat n’est pas disponible'],
  appui: [409, 'cette réponse n’est plus proposée'],
  conversation_effacee: [410, 'cette conversation n’existe plus'],
  trop: [429, 'trop de messages : réessayez plus tard'],
} as const;

function refuser(reply: FastifyReply, code: keyof typeof REFUS): FastifyReply {
  const [statut, error] = REFUS[code];
  return reply.code(statut).header('cache-control', 'no-store').send({ error, code });
}

/** Un texte que Postgres accepte : ni caractère nul, ni moitié d'emoji (un collage coupé à la longueur permise). */
const texteSain = (v: string): string => Buffer.from(v, 'utf8').toString('utf8').replaceAll('\u0000', '').trim();

const envoi = z.object({
  /** Le numéro que le navigateur donne à son message : renvoyé, il porte le même. */
  numero: z.string().regex(/^[0-9a-z]{8,40}$/),
  texte: z.string().max(4096).transform(texteSain).pipe(z.string().min(1).max(4096)),
  /** La réponse touchée, et le message qui la propose ; `message` nul : le premier du scénario, montré avant d'être envoyé. */
  appui: z.object({ id: z.string().regex(/^[\w:-]{1,60}$/), message: z.string().regex(/^site:[\w:-]{1,100}$/).nullable() }).nullable(),
  ouvertureVue: z.boolean(),
  /** Au premier message seulement : la clé dont naît ce visiteur (`visiteurNe`), et la preuve de Cloudflare. */
  naissance: z.object({ cle: z.string().regex(/^[0-9a-f]{32}$/), defi: z.string().max(2048) }).nullable(),
});
const parametres = z.object({ code: z.string().regex(CODE_RE) });
const depuisLu = z.coerce.number().int().positive().max(8.64e15);

export function registerChatSite(app: FastifyInstance, deps: ChatSiteRouteDeps, debit: CompteurDebit): void {
  const connus = new ClesResolues(1000);
  const avertirBudget = avertissementBorne('chat du site : budget des codes jamais vus épuisé (CODES_INCONNUS_PAR_MINUTE), des codes inconnus sont refusés');
  const portes = cacheCourt<Porte | null>(DUREE_MS);
  const pages = cacheCourt<string>(DUREE_MS);
  const ouvrirFichier = creerOuvreurDeFichiers(deps);

  /** Le chat qu'ouvre ce code, ou `null` : inconnu, éteint, qui ouvre WhatsApp, d'un espace sans chat. Aucune réponse ne dit lequel. */
  async function porteDe(req: FastifyRequest): Promise<Porte | null> {
    const lu = parametres.safeParse(req.params);
    if (!lu.success) return null;
    const { code } = lu.data;
    if (!connus.connait(code) && !deps.budgetInconnus.take('codes-inconnus')) {
      avertirBudget();
      return null;
    }
    return portes.lire(code, async () => {
      const widget = await deps.widgets.parCode(code);
      if (widget === null) {
        connus.oublier(code);
        return null;
      }
      connus.retenir(code);
      if (!deps.ouvre(widget)) return null;
      const graphe = widget.devenir === 'scenario' && widget.workflowId !== null ? await deps.scenario(widget.tenantId, widget.workflowId) : null;
      return { widget, ouverture: graphe && ouvertureAffichable(graphe) };
    });
  }

  const visiteurDe = (req: FastifyRequest, tenantId: string) => {
    const jeton = req.headers['x-chat-jeton'];
    return typeof jeton === 'string' ? lireVisiteur(jeton, tenantId, deps.secret) : null;
  };
  /** Sa fiche a-t-elle été effacée ? Un jeton tout neuf désigne une fiche que le worker n'a pas encore écrite. */
  const efface = async (tenantId: string, v: { visiteurId: string; le: Date }): Promise<boolean> =>
    Date.now() - v.le.getTime() > NAISSANCE_MS && (await deps.contacts.findIdByWaId(tenantId, v.visiteurId)) === null;

  async function rendre(porte: Porte): Promise<string> {
    const { widget, ouverture } = porte;
    const reglage = lireReglageDuChat(widget.chat);
    const p = await presenterWidget(deps, widget);
    return pageDuPanneau({
      ouvert: true,
      nom: reglage.nom,
      accueil: reglage.accueil,
      phrases: reglage.phrases,
      ouverture,
      couleur: p.couleur,
      badge: p.badge,
      whatsapp: reglage.whatsapp && p.lien !== null ? { lien: p.lien, qr: p.svgQr } : null,
      confidentialite: reglage.confidentialite,
      defi: deps.defi?.cleDuSite ?? null,
    });
  }

  app.get(ROUTE_PANNEAU, { config: { entetes: ENTETES_DU_PANNEAU } }, async (req, reply) => {
    reply.header('content-type', 'text/html; charset=utf-8');
    const porte = await porteDe(req);
    if (porte === null) return reply.code(404).header('cache-control', 'no-store').send(PAGE_INDISPONIBLE);
    const page = await pages.lire(porte.widget.code, () => rendre(porte));
    return reply.header('cache-control', 'public, max-age=60').send(page);
  });

  app.get(ROUTE_ESSAI, { config: { entetes: ENTETES_DE_L_ESSAI } }, async (req, reply) => {
    const porte = await porteDe(req);
    if (porte === null) return refuser(reply, 'indisponible');
    return reply.header('content-type', 'text/html; charset=utf-8').header('cache-control', 'no-store').send(pageDeLEssai(porte.widget.code));
  });

  app.post(`${ROUTE_PANNEAU}/messages`, { bodyLimit: 65_536 }, async (req, reply) => {
    const porte = await porteDe(req);
    if (porte === null) return refuser(reply, 'indisponible');
    const lu = envoi.safeParse(req.body);
    if (!lu.success) return refuser(reply, 'requete');
    const { numero, naissance } = lu.data;
    const { tenantId, code } = porte.widget;

    const connu = visiteurDe(req, tenantId);
    if (connu === null) {
      // Un jeton qui ne se lit plus, sans clé de naissance : le panneau repart comme un visiteur neuf.
      if (naissance === null) return refuser(reply, 'conversation_effacee');
      if (deps.defi && (await deps.defi.verificateur.verifierAvecPanne(naissance.defi, ipIndicative(req))) === 'refuse') return refuser(reply, 'defi');
      if (!(await unVisiteurDePlus(debit, deps.plafonds, tenantId, reseauDuClient(req)))) return refuser(reply, 'trop');
    }
    const visiteurId = connu?.visiteurId ?? visiteurNe(tenantId, naissance!.cle, deps.secret);
    if (!(await unMessageDePlus(debit, deps.plafonds, visiteurId))) return refuser(reply, 'trop');
    if (connu !== null && (await efface(tenantId, connu))) return refuser(reply, 'conversation_effacee');

    let { texte, appui } = lu.data;
    let ouvertureVue = lu.data.ouvertureVue && porte.ouverture !== null;
    if (appui?.message) {
      const propose = await deps.lecture.reponseProposee(tenantId, visiteurId, appui.message, appui.id);
      if (propose === null) return refuser(reply, 'appui');
      texte = propose;
    } else if (appui && (porte.ouverture === null || reponseDe(porte.ouverture, appui.id) !== texte)) {
      // Le scénario a changé entre l'affichage et l'appui : ce qu'il a touché reste ce qu'il dit, sans être une réponse.
      appui = null;
      ouvertureVue = false;
    }

    const place = await deps.contacts.aUnePlace(tenantId, visiteurId);
    const id = `site:${visiteurId}:${numero}`;
    const job: JobEntrantDuSite = { tenantId, code, visiteurId, messageId: id, texte, appui, ouvertureVue, recuLe: new Date().toISOString() };
    // Même sans place : c'est la porte du worker qui prévient l'équipe qu'un inconnu a trouvé l'espace plein, comme sur WhatsApp.
    await deps.queue.enqueue(FILE_ENTRANT_SITE, job, { groupId: visiteurId });
    if (!place) return refuser(reply, 'indisponible');
    return reply.header('cache-control', 'no-store').send({ id, ...(connu === null ? { jeton: signerVisiteur(tenantId, visiteurId, deps.secret, new Date()) } : {}) });
  });

  app.get<{ Querystring: { depuis?: unknown } }>(`${ROUTE_PANNEAU}/messages`, { exposeHeadRoute: false }, async (req, reply) => {
    const porte = await porteDe(req);
    if (porte === null) return refuser(reply, 'indisponible');
    const { tenantId } = porte.widget;
    const connu = visiteurDe(req, tenantId);
    if (connu === null) return refuser(reply, 'conversation_effacee');
    if (!deps.lectures.take(connu.visiteurId)) return refuser(reply, 'trop');
    const depuis = depuisLu.safeParse(req.query.depuis);
    const fil = await deps.lecture.fil(tenantId, connu.visiteurId, depuis.success ? new Date(depuis.data - RECOUVREMENT_MS) : null);
    if (!fil.existe && (await efface(tenantId, connu))) return refuser(reply, 'conversation_effacee');
    await deps.lecture.marquerLus(tenantId, connu.visiteurId, fil.messages.filter((m) => !m.lu).map((m) => m.id));
    const maintenant = Date.now();
    return reply.header('cache-control', 'no-store').send({
      messages: fil.messages.map(({ id, de, contenu, le }) => ({ id, de, contenu: pourLePanneau(contenu, tenantId, id, deps.secret, maintenant), le: le.getTime() })),
      robot: fil.robot,
    });
  });

  app.get<{ Params: { fichier: string } }>(`${ROUTE_PANNEAU}/fichiers/:fichier`, { exposeHeadRoute: false }, async (req, reply) => {
    // 🔴 Dans un `try` : le gestionnaire global écrirait `req.url` au journal, donc une adresse encore valable.
    try {
      const porte = await porteDe(req);
      if (porte === null) return refuser(reply, 'indisponible');
      const { tenantId } = porte.widget;
      const lu = lireNomDeFichier(req.params.fichier, tenantId, deps.secret, Date.now());
      if (lu === null) return refuser(reply, 'indisponible');
      if (!deps.lectures.take(`${lu.messageId}|${lu.place}`)) return refuser(reply, 'trop');
      const contenu = await deps.lecture.contenuEnvoye(tenantId, lu.messageId);
      const demande = contenu && fichierDe(contenu, lu.place);
      const f = demande && (await ouvrirFichier(tenantId, demande));
      if (f === 'occupe') return refuser(reply, 'trop');
      if (!f) return refuser(reply, 'indisponible');

      const plage = plageDemandee(req.headers.range, f.taille);
      if (plage === 'impossible') return reply.code(416).header('content-range', `bytes */${f.taille}`).send();
      const { debut, fin } = plage ?? { debut: 0, fin: f.taille - 1 };
      const octets = await f.lire({ debut, fin });
      if (octets === null) return refuser(reply, 'indisponible');
      if (plage) reply.code(206).header('content-range', `bytes ${debut}-${fin}/${f.taille}`);
      return reply
        .headers({ ...enTetesMedia(f.mime, f.nom, 'fichier'), 'cache-control': 'private, max-age=900', 'accept-ranges': 'bytes', 'content-length': fin - debut + 1 })
        .send(octets);
    } catch (err) {
      journaliser('error', 'chat_site_fichier_illisible', { err });
      return refuser(reply, 'indisponible');
    }
  });
}
