import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { creerPlaces } from '../api/entete-par-url';
import { ClesResolues, avertissementBorne, type RateLimiter } from '../auth/rate-limit';
import type { VerificateurAvecPanne } from '../auth/turnstile';
import { FILE_ENTRANT_SITE, type JobEntrantDuSite } from '../chat-site/entrant';
import { reponseDe, type ContenuDuSite } from '../chat-site/contenu';
import { creerOuvreurDeFichiers, fichierDe, lireNomDeFichier, plageDemandee, pourLePanneau, type DepsFichiers } from '../chat-site/fichiers';
import { formulaireDuSite, validerReponse, type EcranDuSite } from '../chat-site/formulaire';
import { lireVisiteur, signerVisiteur, visiteurNe } from '../chat-site/jeton';
import type { EtatDuFil, PgLectureDuSite } from '../chat-site/lecture.pg';
import { ouvertureAffichable } from '../chat-site/ouverture';
import { ENTETES_DE_L_ESSAI, ENTETES_DU_PANNEAU, PAGE_INDISPONIBLE, pageDeLEssai, pageDuPanneau } from '../chat-site/page';
import { ACCEPTE, identifiantDePiece, lireDepot, nomDePiece, POIDS_MAX, typeDePiece } from '../chat-site/pieces';
import { unFichierDePlus, unMessageDePlus, unVisiteurDePlus, type PlafondsDuChat } from '../chat-site/plafonds';
import { pageDuVisiteur, PRESENCE_MS } from '../chat-site/presence';
import { messageDeSuite } from '../chat-site/suite';
import type { PgSuites } from '../chat-site/suite.pg';
import type { PgContactStore } from '../crm/contact-store.pg';
import type { CompteurDebit } from '../db/debit';
import type { PgDocumentsContact } from '../documents/store.pg';
import type { FlowRow } from '../flow/store.pg';
import { enTetesMedia } from '../inbox/media-entrant';
import { cacheCourt } from '../lib/cache-court';
import { texteSain } from '../lib/couper';
import { journaliser } from '../lib/journal';
import { ipIndicative, reseauDuClient } from '../ops/tentatives';
import type { Queue } from '../queue/queue';
import { lienDuWidget, ROUTE_ESSAI, ROUTE_PANNEAU } from '../widgets/adresses';
import { presenterWidget, type DepsPresentation } from '../widgets/presentation';
import type { WidgetRow } from '../widgets/store.pg';
import type { WorkflowGraph } from '../workflow/graph';
import { lireReglageDuChat } from '../../web/lib/partage/widgets';
import { CODE_RE } from './widget-public';

/**
 * LA PORTE DU CHAT DU SITE (`docs/superpowers/plans/2026-12-23-live-chat-lot-2-discuter.md`), classe `code-url`. Appelée par le
 * navigateur de n'importe quel visiteur, d'où quatre règles :
 *  1. 🔴 L'espace vient du WIDGET (le code de l'adresse), le visiteur de son JETON signé (`x-chat-jeton`). Jamais du corps.
 *  2. Rien de ce que dit le navigateur n'est cru : une réponse touchée se retrouve dans ce qu'on lui a montré, le type d'un fichier dans
 *     ses octets.
 *  3. Elle n'écrit rien dans les fiches ni les conversations, sauf ce qu'il a vu et qu'il est là : un message part dans la file du
 *     worker (`src/chat-site/entrant.ts`), qui le traite comme un message WhatsApp. Elle seule est tenue par des plafonds et le défi
 *     de Cloudflare.
 *  4. Un refus porte un code que le panneau traduit, jamais ce qui l'a causé.
 */
export interface ChatSiteRouteDeps extends DepsPresentation, DepsFichiers {
  /** Le widget d'un code, `null` s'il n'existe pas : c'est lui qui rend l'espace (`PgWidgetStore.parCode`). */
  widgets: { parCode(code: string): Promise<WidgetRow | null> };
  /** Ce widget ouvre-t-il le chat ? La même règle que sa bulle (`widgetPublic.chat`). */
  ouvre(widget: WidgetRow): boolean;
  /** Le graphe d'un scénario de l'espace, pour montrer son premier message à l'ouverture. */
  scenario(tenantId: string, workflowId: string): Promise<WorkflowGraph | null>;
  lecture: Pick<PgLectureDuSite, 'etat' | 'noterPresence' | 'fil' | 'nonVus' | 'reponseProposee' | 'proposeFormulaire' | 'marquerLus' | 'contenuEnvoye'>;
  /** Quand l'équipe de cet espace reprend (`creerRepriseDeLEquipe`) ; `null` : elle est là, ou rien à promettre. */
  reprise(tenantId: string): Promise<Date | null>;
  /** Un formulaire de l'espace (`PgFlowStore.getById`). */
  formulaire(tenantId: string, flowId: string): Promise<FlowRow | null>;
  contacts: Pick<PgContactStore, 'aUnePlace' | 'findIdByWaId'>;
  /** Le code qui fait continuer un visiteur sur WhatsApp, et le numéro où sa conversation continue déjà. */
  suites: Pick<PgSuites, 'codeDe' | 'suivie'>;
  /** Range ce qu'il joint, et rend l'identifiant de son message ; `null` rendu : plus de place. `null` : l'envoi de fichiers est fermé. */
  rangerPiece: ((piece: Parameters<PgDocumentsContact['deposerPiece']>[0]) => Promise<string | null>) | null;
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
/** Combien de temps il attend l'équipe avant que le chat ne lui propose la réponse sur WhatsApp. */
const PATIENCE_MS = 2 * 60_000;
/** Une relecture revient un peu en arrière : un message écrit avant un autre peut apparaître après lui. */
const RECOUVREMENT_MS = 10_000;
/**
 * Combien de fichiers cette copie reçoit à la fois (16 Mo chacun au plus, en mémoire), et combien pour un même espace : des dépôts qui
 * traînent sur un site ne ferment pas l'envoi des autres.
 */
const DEPOTS = 4;
const DEPOTS_PAR_ESPACE = 2;
/** Combien de temps l'un d'eux peut arriver, et rester muet. */
const DELAIS_D_UN_DEPOT = { totalMs: 2 * 60_000, silenceMs: 30_000 };

const REFUS = {
  requete: [400, 'message illisible'],
  defi: [403, 'la vérification anti-robot n’a pas abouti'],
  indisponible: [404, 'ce chat n’est pas disponible'],
  appui: [409, 'cette réponse n’est plus proposée'],
  pas_encore: [409, 'cette conversation n’est pas encore écrite'],
  conversation_effacee: [410, 'cette conversation n’existe plus'],
  sur_whatsapp: [410, 'cette conversation continue sur WhatsApp'],
  fichier_lourd: [413, 'ce fichier dépasse 16 Mo'],
  fichier_refuse: [415, 'ce type de fichier n’est pas accepté'],
  // Pas 408 : Chrome rejoue seul une requête qui le reçoit sur une connexion déjà ouverte.
  fichier_lent: [422, 'ce fichier a mis trop de temps à arriver'],
  formulaire: [422, 'une réponse ne suit pas le formulaire'],
  trop: [429, 'trop de messages : réessayez plus tard'],
  trop_de_fichiers: [429, 'trop de fichiers aujourd’hui : réessayez demain'],
  fichiers_fermes: [503, 'ce chat ne reçoit pas de fichier pour le moment'],
} as const;
type Refus = keyof typeof REFUS;

function refuser(reply: FastifyReply, code: Refus): FastifyReply {
  const [statut, error] = REFUS[code];
  return reply.code(statut).header('cache-control', 'no-store').send({ error, code });
}

const messageMontre = z.string().regex(/^site:[\w:-]{1,100}$/);
const formulaireDUnMessage = z.object({ id: z.string().regex(/^[\w-]{1,60}$/), message: messageMontre });

/** Ce que porte tout envoi, message ou fichier. */
const enveloppe = {
  /** Le numéro que le navigateur donne à son message : renvoyé, il porte le même. */
  numero: z.string().regex(/^[0-9a-z]{8,40}$/),
  ouvertureVue: z.boolean(),
  /** Au premier message seulement : la clé dont naît ce visiteur (`visiteurNe`), et la preuve de Cloudflare. */
  naissance: z.object({ cle: z.string().regex(/^[0-9a-f]{32}$/), defi: z.string().max(2048) }).nullable(),
};
const envoi = z.object({
  ...enveloppe,
  texte: z.string().max(4096).transform(texteSain).pipe(z.string().min(1).max(4096)),
  /** La réponse touchée, et le message qui la propose ; `message` nul : le premier du scénario, montré avant d'être envoyé. */
  appui: z.object({ id: z.string().regex(/^[\w:-]{1,60}$/), message: messageMontre.nullable() }).nullable(),
  /** Un formulaire rempli : ce qu'il a saisi, à juger sur le formulaire que ce message propose. Absent d'un panneau déjà ouvert. */
  formulaire: formulaireDUnMessage.extend({ valeurs: z.record(z.string(), z.unknown()) }).nullish(),
}).refine((e) => !(e.appui && e.formulaire));
/** Un fichier : ses octets sont le corps, le reste est dans l'en-tête `x-chat-envoi` (jamais dans l'adresse, que les journaux gardent). */
const envoiDeFichier = z.object({ ...enveloppe, nom: z.string() });
function lireEntete(brut: unknown): unknown {
  try {
    return JSON.parse(decodeURIComponent(String(brut)));
  } catch {
    return null;
  }
}
const parametres = z.object({ code: z.string().regex(CODE_RE) });
const idDuMessage = (visiteurId: string, numero: string): string => `site:${visiteurId}:${numero}`;
const depuisLu = z.coerce.number().int().positive().max(8.64e15);

export function registerChatSite(app: FastifyInstance, deps: ChatSiteRouteDeps, debit: CompteurDebit): void {
  const connus = new ClesResolues(1000);
  const avertirBudget = avertissementBorne('Live Chat : budget des codes jamais vus épuisé (CODES_INCONNUS_PAR_MINUTE), des codes inconnus sont refusés');
  const portes = cacheCourt<Porte | null>(DUREE_MS);
  const pages = cacheCourt<string>(DUREE_MS);
  const ouvrirFichier = creerOuvreurDeFichiers(deps);
  const depots = creerPlaces(DEPOTS);
  const depotsDUnEspace = new Map<string, ReturnType<typeof creerPlaces>>();
  /** Une place pour un dépôt de cet espace, à rendre ; `null` : il n'y en a plus, pour lui ou pour personne. */
  function placeDeDepot(tenantId: string): (() => void) | null {
    const siennes = depotsDUnEspace.get(tenantId) ?? creerPlaces(DEPOTS_PAR_ESPACE);
    depotsDUnEspace.set(tenantId, siennes);
    const rendreLaSienne = siennes.prendre();
    const rendre = rendreLaSienne && depots.prendre();
    if (rendre === null) {
      rendreLaSienne?.();
      return null;
    }
    return () => { rendre(); rendreLaSienne!(); };
  }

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
  /**
   * Pourquoi sa conversation n'est plus ici ; `null` : elle y est. 🔴 Passée sur WhatsApp, elle ne se lit plus que là : quelqu'un d'autre peut
   * être devant cet ordinateur. Sinon sa fiche a été effacée ; un jeton tout neuf en désigne une que le worker n'a pas encore écrite.
   */
  async function finDe(tenantId: string, v: { visiteurId: string; le: Date }): Promise<Extract<Refus, 'sur_whatsapp' | 'conversation_effacee'> | null> {
    if ((await deps.contacts.findIdByWaId(tenantId, v.visiteurId)) !== null) return null;
    if ((await deps.suites.suivie(tenantId, v.visiteurId)) !== null) return 'sur_whatsapp';
    return Date.now() - v.le.getTime() > NAISSANCE_MS ? 'conversation_effacee' : null;
  }

  /** Qui envoie ceci : un visiteur connu, ou celui qui naît à son premier message, une fois le défi et les plafonds passés. */
  async function entrer(req: FastifyRequest, tenantId: string, naissance: z.infer<typeof envoi>['naissance']): Promise<{ visiteurId: string; nouveau: boolean } | Refus> {
    const connu = visiteurDe(req, tenantId);
    if (connu === null) {
      // Un jeton qui ne se lit plus, sans clé de naissance : le panneau repart comme un visiteur neuf.
      if (naissance === null) return 'conversation_effacee';
      if (deps.defi && (await deps.defi.verificateur.verifierAvecPanne(naissance.defi, ipIndicative(req))) === 'refuse') return 'defi';
      if (!(await unVisiteurDePlus(debit, deps.plafonds, tenantId, reseauDuClient(req)))) return 'trop';
    }
    const visiteurId = connu?.visiteurId ?? visiteurNe(tenantId, naissance!.cle, deps.secret);
    if (!(await unMessageDePlus(debit, deps.plafonds, visiteurId))) return 'trop';
    return (connu && (await finDe(tenantId, connu))) ?? { visiteurId, nouveau: connu === null };
  }

  /** Remet l'envoi au worker, et rend au panneau son identifiant, avec le jeton d'un nouveau venu. */
  async function remettre(
    reply: FastifyReply, { widget: { tenantId, code } }: Porte, { visiteurId, nouveau }: { visiteurId: string; nouveau: boolean }, place: boolean,
    messageId: string, contenu: Pick<JobEntrantDuSite, 'texte' | 'appui' | 'formulaire' | 'piece' | 'ouvertureVue'>,
  ): Promise<FastifyReply> {
    const job: JobEntrantDuSite = { tenantId, code, visiteurId, messageId, ...contenu, recuLe: new Date().toISOString() };
    // Même sans place : c'est la porte du worker qui prévient l'équipe qu'un inconnu a trouvé l'espace plein, comme sur WhatsApp.
    await deps.queue.enqueue(FILE_ENTRANT_SITE, job, { groupId: visiteurId });
    if (!place) return refuser(reply, 'indisponible');
    return reply.header('cache-control', 'no-store').send({ id: messageId, ...(nouveau ? { jeton: signerVisiteur(tenantId, visiteurId, deps.secret, new Date()) } : {}) });
  }

  /** Le formulaire que CE message propose à CE visiteur, tel que nous le relisons ; `null` : il ne le lui propose pas, ou plus. */
  async function formulairePropose(tenantId: string, visiteurId: string, f: z.infer<typeof formulaireDUnMessage>): Promise<{ ref: string | null; ecrans: EcranDuSite[] } | null> {
    if (!(await deps.lecture.proposeFormulaire(tenantId, visiteurId, f.message, f.id))) return null;
    const lu = formulaireDuSite(await deps.formulaire(tenantId, f.id));
    return 'refus' in lu ? null : lu;
  }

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
      fichiers: deps.rangerPiece === null ? null : { accepte: ACCEPTE, max: POIDS_MAX },
    });
  }

  app.get<{ Querystring: { v?: unknown } }>(ROUTE_PANNEAU, { config: { entetes: ENTETES_DU_PANNEAU } }, async (req, reply) => {
    reply.header('content-type', 'text/html; charset=utf-8');
    let porte = await porteDe(req);
    // La console qui vient de changer ce chat en demande la version (`?v=`) : ce process oublie la sienne si elle est plus vieille.
    const { v } = req.query;
    if (porte !== null && typeof v === 'string' && v > porte.widget.updatedAt && deps.lectures.take(`version:${porte.widget.code}`)) {
      portes.invalider(porte.widget.code);
      porte = await porteDe(req);
    }
    if (porte === null) return reply.code(404).header('cache-control', 'no-store').send(PAGE_INDISPONIBLE);
    const servie = porte;
    const page = await pages.lire(`${servie.widget.code} ${servie.widget.updatedAt}`, () => rendre(servie));
    return reply.header('cache-control', 'public, max-age=60').send(page);
  });

  app.get(ROUTE_ESSAI, { config: { entetes: ENTETES_DE_L_ESSAI } }, async (req, reply) => {
    const porte = await porteDe(req);
    if (porte === null) return refuser(reply, 'indisponible');
    return reply.header('content-type', 'text/html; charset=utf-8').header('cache-control', 'no-store').send(pageDeLEssai(porte.widget.code));
  });

  // 128 Ko : un formulaire de quelques dizaines de longs champs, accents compris.
  app.post(`${ROUTE_PANNEAU}/messages`, { bodyLimit: 131_072 }, async (req, reply) => {
    const porte = await porteDe(req);
    if (porte === null) return refuser(reply, 'indisponible');
    const lu = envoi.safeParse(req.body);
    if (!lu.success) return refuser(reply, 'requete');
    const { tenantId } = porte.widget;
    const entree = await entrer(req, tenantId, lu.data.naissance);
    if (typeof entree === 'string') return refuser(reply, entree);
    const { visiteurId } = entree;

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

    let formulaire: JobEntrantDuSite['formulaire'];
    if (lu.data.formulaire) {
      const propose = await formulairePropose(tenantId, visiteurId, lu.data.formulaire);
      if (propose === null) return refuser(reply, 'appui');
      const valeurs = validerReponse(propose.ecrans, lu.data.formulaire.valeurs);
      if (valeurs === null) return refuser(reply, 'formulaire');
      formulaire = { id: lu.data.formulaire.id, ref: propose.ref, valeurs };
    }

    const place = await deps.contacts.aUnePlace(tenantId, visiteurId);
    return remettre(reply, porte, entree, place, idDuMessage(visiteurId, lu.data.numero), { texte, appui, ...(formulaire ? { formulaire } : {}), ouvertureVue });
  });

  void app.register(async (portee) => {
    // 🔴 Les octets ne se lisent qu'une fois vérifiés le widget, le visiteur, ses plafonds et les places, par la route elle-même : un
    // analyseur, lui, les lirait avant elle.
    portee.removeContentTypeParser('application/octet-stream');
    portee.addContentTypeParser('application/octet-stream', (_req, _flux, fait) => { fait(null); });
    portee.post(`${ROUTE_PANNEAU}/fichiers`, async (req, reply) => {
      const porte = await porteDe(req);
      if (porte === null) return refuser(reply, 'indisponible');
      if (deps.rangerPiece === null) return refuser(reply, 'fichiers_fermes');
      const lu = envoiDeFichier.safeParse(lireEntete(req.headers['x-chat-envoi']));
      if (!lu.success) return refuser(reply, 'requete');
      if (Number(req.headers['content-length']) > POIDS_MAX) return refuser(reply, 'fichier_lourd');
      const { tenantId } = porte.widget;
      const entree = await entrer(req, tenantId, lu.data.naissance);
      if (typeof entree === 'string') return refuser(reply, entree);
      const { visiteurId } = entree;
      if (!(await unFichierDePlus(debit, deps.plafonds, visiteurId))) return refuser(reply, 'trop_de_fichiers');

      const rendre = placeDeDepot(tenantId);
      if (rendre === null) return refuser(reply, 'trop');
      try {
        const octets = await lireDepot(req.raw, POIDS_MAX, DELAIS_D_UN_DEPOT);
        if (typeof octets === 'string') return refuser(reply, octets);
        const type = typeDePiece(octets);
        if (type === null) return refuser(reply, 'fichier_refuse');
        const messageId = idDuMessage(visiteurId, lu.data.numero);
        const nom = nomDePiece(lu.data.nom, type);
        const place = await deps.contacts.aUnePlace(tenantId, visiteurId);
        // Sans place, rien ne se range : le worker n'écrira pas ce message.
        const id = place ? await deps.rangerPiece({ tenantId, visiteurId, messageId, nom, mime: type.mime, octets }) : identifiantDePiece(messageId).mediaId;
        if (id === null) return refuser(reply, 'fichiers_fermes');
        return await remettre(reply, porte, entree, place, messageId, {
          texte: `[${type.type}]`, appui: null, piece: { id, type: type.type, mime: type.mime, nom }, ouvertureVue: lu.data.ouvertureVue && porte.ouverture !== null,
        });
      } finally {
        rendre();
      }
    });
  });

  /** Il est là, sur la page que dit son panneau : une écriture toutes les vingt secondes au plus, ou quand il change de page. */
  async function noterPresence(req: FastifyRequest, tenantId: string, visiteurId: string, etat: EtatDuFil): Promise<void> {
    const page = pageDuVisiteur(req.headers['x-chat-page']);
    if (etat.vuIlYaMs === null || etat.vuIlYaMs > PRESENCE_MS || etat.page !== page) await deps.lecture.noterPresence(tenantId, visiteurId, page);
  }

  // `ferme` : son panneau est fermé, il ne voit rien du fil. Rien ne passe « lu », et sa bulle apprend seulement ce qui l'attend.
  app.get<{ Querystring: { depuis?: unknown; ferme?: unknown } }>(`${ROUTE_PANNEAU}/messages`, { exposeHeadRoute: false }, async (req, reply) => {
    const porte = await porteDe(req);
    if (porte === null) return refuser(reply, 'indisponible');
    const { tenantId } = porte.widget;
    const connu = visiteurDe(req, tenantId);
    if (connu === null) return refuser(reply, 'conversation_effacee');
    const { visiteurId } = connu;
    if (!deps.lectures.take(visiteurId)) return refuser(reply, 'trop');
    const etat = await deps.lecture.etat(tenantId, visiteurId);
    const fin = etat === null ? await finDe(tenantId, connu) : null;
    if (fin !== null) return refuser(reply, fin);
    if (etat !== null) await noterPresence(req, tenantId, visiteurId, etat);
    reply.header('cache-control', 'no-store');
    if (req.query.ferme !== undefined) return reply.send({ nonVus: await deps.lecture.nonVus(tenantId, visiteurId) });

    const depuis = depuisLu.safeParse(req.query.depuis);
    const messages = await deps.lecture.fil(tenantId, visiteurId, depuis.success ? new Date(depuis.data - RECOUVREMENT_MS) : null);
    await deps.lecture.marquerLus(tenantId, visiteurId, messages.filter((m) => !m.lu).map((m) => m.id));
    const reprise = etat?.attendEquipe ? await deps.reprise(tenantId) : null;
    // Fermée, ou muette depuis deux minutes : le chat lui propose de recevoir la réponse sur WhatsApp.
    const attendTrop = etat?.attendEquipe === true && (reprise !== null || etat.muetDepuisMs > PATIENCE_MS);
    const maintenant = Date.now();
    return reply.send({
      messages: messages.map(({ id, de, contenu, le }) => ({ id, de, contenu: pourLePanneau(contenu, tenantId, id, deps.secret, maintenant), le: le.getTime() })),
      robot: etat?.robot ?? false,
      ...(reprise ? { reprise: reprise.getTime() } : {}),
      ...(attendTrop && lireReglageDuChat(porte.widget.chat).whatsapp ? { whatsapp: true } : {}),
    });
  });

  /**
   * Le lien de son icône WhatsApp, avec le message qui fait continuer SA conversation. Demandé une fois par page, dès qu'elle existe : une
   * fenêtre ouverte après une attente du réseau est bloquée par Safari. Le lien nul : le client n'a plus de numéro, l'icône s'en va.
   */
  app.get<{ Querystring: { langue?: unknown } }>(`${ROUTE_PANNEAU}/whatsapp`, { exposeHeadRoute: false }, async (req, reply) => {
    const porte = await porteDe(req);
    if (porte === null) return refuser(reply, 'indisponible');
    const { tenantId, chat } = porte.widget;
    const connu = visiteurDe(req, tenantId);
    if (connu === null) return refuser(reply, 'conversation_effacee');
    if (!deps.lectures.take(connu.visiteurId)) return refuser(reply, 'trop');
    const fin = await finDe(tenantId, connu);
    if (fin !== null) return refuser(reply, fin);
    reply.header('cache-control', 'no-store');
    const numero = lireReglageDuChat(chat).whatsapp ? await deps.numero(tenantId) : null;
    if (lienDuWidget(numero, '') === null) return reply.send({ lien: null, qr: null });
    const code = await deps.suites.codeDe(tenantId, connu.visiteurId);
    if (code === null) return refuser(reply, 'pas_encore');
    const lien = lienDuWidget(numero, messageDeSuite(code, req.query.langue === 'en' ? 'en' : 'fr'))!;
    return reply.send({ lien, qr: await deps.qrSvg(lien) });
  });

  app.get<{ Params: { formulaire: string }; Querystring: { message?: unknown } }>(`${ROUTE_PANNEAU}/formulaires/:formulaire`, { exposeHeadRoute: false }, async (req, reply) => {
    const porte = await porteDe(req);
    if (porte === null) return refuser(reply, 'indisponible');
    const { tenantId } = porte.widget;
    const connu = visiteurDe(req, tenantId);
    if (connu === null) return refuser(reply, 'conversation_effacee');
    if (!deps.lectures.take(connu.visiteurId)) return refuser(reply, 'trop');
    const lu = formulaireDUnMessage.safeParse({ id: req.params.formulaire, message: req.query.message });
    const propose = lu.success ? await formulairePropose(tenantId, connu.visiteurId, lu.data) : null;
    if (propose === null) return refuser(reply, 'appui');
    return reply.header('cache-control', 'no-store').send({ ecrans: propose.ecrans });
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
