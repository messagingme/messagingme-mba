import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { forbidNonAdmin } from '../auth/middleware';
import type { Guard } from '../auth/middleware';
import { urlRecuperable } from '../lib/page-distante';
import { lienWaMe } from '../lib/wa-me';
import { textePreRempli } from '../channels-me/jeton';
import type { Connexion, ConnexionPublique, Organisation, MessageChannel, Message } from '../channels-me/types';
import type { LienRow } from '../channels-me/link-store.pg';
import type { ConversationsDunLien } from '../channels-me/conversions';
import type { PostRow } from '../channels-me/post-store.pg';
import type { PublicationChannelsMe, ResultatPublication } from '../channels-me/publication';
import { journaliserDistantChannelsMe } from '../channels-me/journal';
import { espaceVerifie, estUuid } from './scope';

/** Ce que les routes lisent et écrivent de la connexion à la chaîne. */
export interface ConnexionsChannelsMe {
  /** Projection publique de la connexion : jamais les colonnes chiffrées. null = rien de provisionné. */
  get(tenantId: string): Promise<ConnexionPublique | null>;
  /** Les identifiants en clair, déchiffrés par le store. Ils ne servent qu'au client, ils ne sortent jamais d'ici. */
  getSecrets(tenantId: string): Promise<Connexion | null>;
  upsert(tenantId: string, c: Connexion): Promise<void>;
  markVerified(tenantId: string): Promise<void>;
  /**
   * Débranche la chaîne : oublie les identifiants, rien d'autre (`PgChannelsMeConnectionStore.supprimer`).
   * `true` = une connexion existait.
   */
  supprimer(tenantId: string): Promise<boolean>;
}

/** Les appels à l'API Channels Me. */
export interface ClientChannelsMe {
  getOrganisation(cx: Connexion): Promise<Organisation>;
  listChannels(cx: Connexion): Promise<MessageChannel[]>;
  getMessages(cx: Connexion): Promise<Message[]>;
}

/** Ce que les routes lisent et écrivent des liens de chaîne. */
export interface LiensChannelsMe {
  list(tenantId: string): Promise<LienRow[]>;
  byId(tenantId: string, id: string): Promise<LienRow | null>;
  /** Les conversations démarrées par chaque bouton de chaîne. */
  conversationsParLien(tenantId: string): Promise<{ parLien: ConversationsDunLien[]; partiel: boolean }>;
  /**
   * Allume l'automation compagnon d'un lien : après une publication réussie, ou par réparation manuelle
   * (POST /links/:id/enable). Prend un `linkId`, jamais un `automationId` : l'automation est possédée par le lien,
   * hors de portée de `PgAutomationStore`, et `PgChannelsMeLinkStore.allumerAutomation` porte sa garde miroir. Un
   * lien sans automation ou d'un autre espace ne touche aucune ligne, sans échec.
   */
  allumerAutomation(tenantId: string, linkId: string): Promise<void>;
  /** Eteint l'automation compagnon d'un lien (chemin : POST /links/:id/disable). Meme garde, meme store. */
  eteindreAutomation(tenantId: string, linkId: string): Promise<void>;
}

/** Les posts publiés sur la chaîne. */
export interface PostsChannelsMe {
  list(tenantId: string): Promise<PostRow[]>;
}

/** Le plafond de la demande d'activation : clé = la personne, jamais `req.ip` (derrière le proxy, le même pour tous). */
export interface LimiteurActivationChaine {
  take(cle: string): boolean;
}

/**
 * Chaîne WhatsApp (Channels Me) : publier un post dont le bouton (lien wa.me pré-rempli) démarre un scénario.
 * Lecture ouverte à tout compte authentifié, écritures admin : publier sur une chaîne, c'est parler à toute une
 * audience sans relecture humaine.
 */
export interface ChannelsMeRouteDeps {
  connexions: ConnexionsChannelsMe;
  client: ClientChannelsMe;
  liens: LiensChannelsMe;
  posts: PostsChannelsMe;
  /** Le cycle création/publication : gardes, ordre fournisseur-écritures et compensations. */
  publication: PublicationChannelsMe;
  /** Numero WhatsApp affiche du tenant. null = aucun numero connecte, donc aucun lien wa.me possible. */
  getDisplayPhoneNumber(tenantId: string): Promise<string | null>;

  /** Demande d'activation (notification Telegram). */
  demanderActivation(input: { tenantId: string; userId: string | null; message: string }): Promise<void>;
  /**
   * Trois demandes par minute et par personne : le MÊME objet pour la route et pour l'outil de Claude (lot 7 du CSM,
   * livraison 7.11), sinon chacun aurait son propre plafond.
   */
  limiteurActivation: LimiteurActivationChaine;
}

const ID_EXTERNE = z.string().trim().min(1).max(200);
const SECRET_TIERS = z.string().trim().min(1).max(500);

const connexionSchema = z.object({
  orgId: ID_EXTERNE, channelId: ID_EXTERNE, apiKey: SECRET_TIERS, secret: SECRET_TIERS,
});
const lienSchema = z.object({
  workflowId: z.string().uuid(),
  startNodeId: z.string().trim().min(1).max(200).nullish(),
  phrase: z.string().trim().min(1).max(300),
  maxParHeure: z.number().int().min(1).max(100_000).nullish(),
});
const postSchema = z.object({
  text: z.string().trim().min(1).max(4096),
  mediaUrl: z.string().trim().url().max(2000).optional(),
  linkId: z.string().uuid().optional(),
});
const demandeSchema = z.object({ message: z.string().trim().max(2000).optional() });

/** Le refus d'une fonction commune : son statut HTTP et sa phrase, que la route envoie et que l'outil traduit. */
export interface RefusChaine { ok: false; statut: 400 | 404 | 409 | 422 | 424 | 429; error: string }
const refus = (statut: RefusChaine['statut'], error: string): RefusChaine => ({ ok: false, statut, error });

/** Le lien d'un bouton, tel que l'écran et Claude le reçoivent : le `wa.me` prêt, jamais recomposé ailleurs. */
export type LienChaineVue = LienRow & { texteRempli: string; waMeUrl: string | null };
const vueDuLien = (l: LienRow, phone: string | null): LienChaineVue => {
  const texte = textePreRempli(l.phrase);
  return { ...l, texteRempli: texte, waMeUrl: lienWaMe(phone, texte) };
};

/** L'état de la connexion lue chez Channels Me : `non_configuree`, `ok`, ou `injoignable` (le tiers se tait). */
export type DistantChaine = 'ok' | 'non_configuree' | 'injoignable';

/**
 * LA CONNEXION (`GET .../connection`, et l'outil `get_channel_state`, livraison 7.11 du CSM) : la projection publique,
 * l'organisation et les chaînes lues en direct. Une panne du tiers garde la connexion visible (`injoignable`), sinon
 * l'écran laisserait croire qu'il n'y a rien de provisionné et le client ressaisirait des identifiants bons.
 */
export async function lireConnexionChaine(
  deps: Pick<ChannelsMeRouteDeps, 'connexions' | 'client'>, tenant: string,
): Promise<{ connection: ConnexionPublique | null; organisation: Organisation | null; channels: MessageChannel[]; distant: DistantChaine }> {
  const connection = await deps.connexions.get(tenant);
  if (!connection) return { connection: null, organisation: null, channels: [], distant: 'non_configuree' };
  const cx = await deps.connexions.getSecrets(tenant);
  if (!cx) return { connection, organisation: null, channels: [], distant: 'non_configuree' };
  try {
    // Les deux objets sont ceux que le schéma Zod du client a laissés passer, pas le corps distant tel quel :
    // une page HTML d'erreur ou un champ inattendu n'arrive jamais jusqu'ici.
    const { organisation, channels } = await essayerIdentifiantsChaine(deps.client, cx);
    return { connection, organisation, channels, distant: 'ok' };
  } catch (err) {
    journaliserDistantChannelsMe(tenant, 'connection_read', err);
    return { connection, organisation: null, channels: [], distant: 'injoignable' };
  }
}

/** Les quatre identifiants d'une connexion, lus d'un corps non fiable ; `null` quand l'un manque ou déborde. */
export function identifiantsChaine(brut: unknown): Connexion | null {
  const parse = connexionSchema.safeParse(brut ?? {});
  return parse.success ? parse.data : null;
}
/** Le refus d'identifiants incomplets, celui de la route. */
export const REFUS_IDENTIFIANTS_CHAINE = 'organisation, chaine, cle d’API et secret sont tous requis';
/** Le refus d'identifiants que Channels Me n'accepte pas : message fixe, le corps du tiers ne se relaie jamais. */
export const REFUS_IDENTIFIANTS_REFUSES = 'Channels Me a refuse ces identifiants, ou n’a pas repondu. Verifie l’organisation, la chaine, la cle d’API et le secret.';

/** Essaie des identifiants chez Channels Me : deux lectures, jamais une écriture. Lève si le tiers refuse ou se tait. */
export async function essayerIdentifiantsChaine(
  client: Pick<ClientChannelsMe, 'getOrganisation' | 'listChannels'>, cx: Connexion,
): Promise<{ organisation: Organisation; channels: MessageChannel[] }> {
  const [organisation, channels] = await Promise.all([client.getOrganisation(cx), client.listChannels(cx)]);
  return { organisation, channels };
}

/**
 * LES LIENS (`GET .../links`, et l'outil `list_channel_links`) : un seul numéro lu pour toute la liste, et chaque lien
 * avec son `wa.me` prêt : le front ne recompose jamais une URL publique, comme pour l'adresse d'un webhook entrant.
 */
export async function listerLiensChaine(
  deps: Pick<ChannelsMeRouteDeps, 'liens' | 'getDisplayPhoneNumber'>, tenant: string,
): Promise<{ links: LienChaineVue[]; phone: string | null }> {
  const liens = await deps.liens.list(tenant);
  const phone = await deps.getDisplayPhoneNumber(tenant);
  return { links: liens.map((l) => vueDuLien(l, phone)), phone };
}

/**
 * LA CRÉATION D'UN LIEN (`POST .../links`, et l'outil `create_channel_link`) : les gardes de la phrase vivent dans
 * `creerLien` (`src/channels-me/publication.ts`) ; ici, le corps lu et chaque refus dans les mots de l'écran.
 */
export async function creerLienChaine(
  deps: Pick<ChannelsMeRouteDeps, 'publication'>, tenant: string, brut: unknown,
): Promise<{ ok: true; lien: LienChaineVue } | RefusChaine> {
  const parse = lienSchema.safeParse(brut ?? {});
  if (!parse.success) return refus(400, 'workflowId (uuid) et phrase sont requis');
  const { workflowId, phrase } = parse.data;
  const resultat = await deps.publication.creerLien({
    tenantId: tenant, workflowId, startNodeId: parse.data.startNodeId ?? null, phrase, maxParHeure: parse.data.maxParHeure ?? null,
  });
  switch (resultat.kind) {
    case 'scenario_inconnu':
      return refus(400, 'workflowId inconnu pour ce tenant');
    case 'numero_absent':
      return refus(409, 'aucun numero WhatsApp connecte : connecte un numero avant de creer un lien de chaine');
    case 'phrase_inexploitable':
      return refus(400, 'cette phrase ne contient aucun caractere exploitable : choisis une phrase lisible');
    case 'phrase_jeton_de_test':
      return refus(400, 'cette phrase est le mot de test d un scenario : chaque abonne qui appuierait rejouerait son brouillon. Choisis une autre phrase.');
    case 'phrase_arret':
      return refus(400, 'cette phrase commence par un mot d arret (stop, arret, desabonner) : chaque abonne qui appuierait serait desabonne. Commence-la autrement.');
    case 'phrase_conflit':
      return refus(409, "cette phrase entre en conflit avec celle d'un autre lien ou d'un widget WhatsApp (l'une contient l'autre) : un seul message declencherait les deux");
    case 'phrase_deja_vue':
      return refus(409, `cette phrase apparait deja dans ${resultat.occurrences} message(s) recu(s) : elle declencherait le scenario sur des conversations ordinaires. Choisis une phrase plus specifique.`);
    case 'phrase_conflit_course':
      return refus(409, "cette phrase entre en conflit avec celle d'un autre lien (l'une contient l'autre) : un seul message declencherait les deux scenarios");
    case 'cree':
      return { ok: true, lien: vueDuLien(resultat.lien, resultat.numero) };
  }
}

/**
 * LE BOUTON D'UN LIEN (`POST .../links/:id/enable` et `/disable`, et l'outil `set_channel_link`) : l'état d'un lien est
 * le `enabled` de son automation compagnon, sans second drapeau. L'id passé est TOUJOURS celui du lien : c'est
 * `PgChannelsMeLinkStore` qui résout et garde l'automation compagnon (`possede_par`). Éteindre plutôt que supprimer : un
 * post publié circule pour toujours, l'extinction est réversible ; allumer ferme le chemin de réparation d'un allumage
 * raté après une publication.
 */
export async function basculerLienChaine(
  deps: Pick<ChannelsMeRouteDeps, 'liens'>, tenant: string, id: string, allumer: boolean,
): Promise<{ ok: true } | RefusChaine> {
  if (!estUuid(id)) return refus(404, 'lien inconnu');
  const lien = await deps.liens.byId(tenant, id);
  if (!lien) return refus(404, 'lien inconnu');
  if (lien.automationId === null) {
    return refus(409, allumer
      ? 'ce lien n’a plus d’automation compagnon : il ne peut pas etre active'
      : 'ce lien n’a plus d’automation compagnon : il ne declenche deja plus rien');
  }
  if (allumer) await deps.liens.allumerAutomation(tenant, lien.id);
  else await deps.liens.eteindreAutomation(tenant, lien.id);
  return { ok: true };
}

/** Un post et son statut lu en direct chez Channels Me (`null` quand il est illisible). */
export type PostChaineVue = PostRow & { message: Message | null };

/**
 * LES POSTS (`GET .../posts`, et l'outil `list_channel_posts`) : le statut se lit en direct, rien n'est miroité en base ;
 * une seule lecture sert toute la liste (le tiers ne pagine pas). Sans connexion ou tiers muet, les posts restent, sans
 * statut.
 */
export async function listerPostsChaine(
  deps: Pick<ChannelsMeRouteDeps, 'posts' | 'connexions' | 'client'>, tenant: string,
): Promise<{ posts: PostChaineVue[]; distant: DistantChaine }> {
  const posts = await deps.posts.list(tenant);
  const sansStatut = (distant: DistantChaine) => ({ posts: posts.map((p) => ({ ...p, message: null })), distant });
  const cx = await deps.connexions.getSecrets(tenant);
  if (!cx) return sansStatut('non_configuree');
  if (posts.length === 0) return { posts: [], distant: 'ok' };
  try {
    const messages = await deps.client.getMessages(cx);
    const parId = new Map(messages.map((m) => [String(m.id), m]));
    return { posts: posts.map((p) => ({ ...p, message: parId.get(p.cmMessageId) ?? null })), distant: 'ok' };
  } catch (err) {
    journaliserDistantChannelsMe(tenant, 'posts_read', err);
    return sansStatut('injoignable');
  }
}

/** Un post voulu, lu d'un corps non fiable : le texte, l'image en `https` publique, le lien du bouton. */
export interface PostChaineVoulu { text: string; mediaUrl: string | undefined; linkId: string | undefined }

/**
 * Le corps d'un post, jugé comme l'écran le juge (la route `POST .../posts`, et le geste de la page du oui que prépare
 * `prepare_channel_post`). 🔴 Nous ne récupérons jamais ce média (Channels Me le fait) : pas de résolution DNS ici, la
 * vérification textuelle suffit à refuser un hôte interne, et on exige https en plus.
 */
export function lirePostChaine(brut: unknown): { ok: true; post: PostChaineVoulu } | RefusChaine {
  const parse = postSchema.safeParse(brut ?? {});
  if (!parse.success) return refus(400, 'text requis (1 a 4096 caracteres) ; mediaUrl doit etre une adresse');
  const { text, mediaUrl, linkId } = parse.data;
  if (mediaUrl !== undefined && (!urlRecuperable(mediaUrl) || new URL(mediaUrl).protocol !== 'https:')) {
    return refus(400, 'mediaUrl doit etre une adresse https publique');
  }
  return { ok: true, post: { text, mediaUrl, linkId } };
}

/** Un refus de la publication, dans les mots de l'écran (la page du oui a les siens, au vouvoiement : `REFUS_DU_POST_AU_OUI`). */
export function refusDePublication(kind: Exclude<ResultatPublication['kind'], 'publie'>): RefusChaine {
  switch (kind) {
    case 'connexion_absente':
      return refus(409, 'aucune connexion enregistree : renseigne les identifiants avant de publier');
    case 'lien_inconnu':
      return refus(400, 'linkId inconnu pour ce tenant');
    case 'scenario_inconnu':
      return refus(409, 'le scenario de ce lien n’existe plus');
    case 'scenario_vide':
      return refus(409, 'ce scenario n’a aucune version publiee : publie-le avant de publier le post');
    case 'numero_absent':
      return refus(409, 'aucun numero WhatsApp connecte : impossible de fabriquer le lien du post');
    case 'delivrance_ambigue':
      return refus(409, 'Channels Me n’a pas repondu a temps : impossible de savoir si le message est deja parti. Verifie la chaine (l’onglet Publications) avant toute nouvelle tentative.');
    case 'identifiants_refuses':
      return refus(424, 'Channels Me a refuse NOS identifiants (erreur de notre cote, pas de ton message). Rien n’a ete publie. Si ca persiste, previens-nous : ni le texte ni l’image n’y changeront quoi que ce soit.');
    case 'publication_refusee':
      return refus(422, 'Channels Me a refuse la publication. Verifie le texte et l’image, puis reessaie.');
  }
}

/**
 * LA DEMANDE D'ACTIVATION (`POST .../activation-request`, et l'outil `request_channel_activation`) : sous le MÊME plafond
 * (`limiteurActivation`), puis la notification à l'équipe. `cle` : la personne, sinon l'adresse.
 */
export async function demanderActivationChaine(
  deps: Pick<ChannelsMeRouteDeps, 'demanderActivation' | 'limiteurActivation'>, tenant: string, userId: string | null, cle: string, brut: unknown,
): Promise<{ ok: true } | RefusChaine> {
  if (!deps.limiteurActivation.take(cle)) return refus(429, 'trop de demandes, reessaie plus tard');
  const parse = demandeSchema.safeParse(brut ?? {});
  if (!parse.success) return refus(400, 'message trop long (2000 caracteres maximum)');
  await deps.demanderActivation({ tenantId: tenant, userId, message: parse.data.message ?? '' });
  return { ok: true };
}

export function registerChannelsMeRoutes(app: FastifyInstance, deps: ChannelsMeRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };
  const base = '/tenants/:tenantId/channels-me';

  app.get(`${base}/connection`, opts, async (req, reply) => {
    // 200 même quand le tiers est muet : `distant` le dit (`lireConnexionChaine`).
    return reply.code(200).send(await lireConnexionChaine(deps, espaceVerifie(req)));
  });

  app.put(`${base}/connection`, opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (forbidNonAdmin(req, reply)) return;
    const cx = identifiantsChaine(req.body);
    if (cx === null) return reply.code(400).send({ error: REFUS_IDENTIFIANTS_CHAINE });
    // Remplacement complet, pas un patch : l'écran ne peut pas renvoyer les deux secrets, qui ne redescendent
    // jamais, donc « changer la clé » veut dire ressaisir les quatre champs. Le chiffrement est fait dans le store.
    await deps.connexions.upsert(tenant, cx);
    // On relit la projection publique : la réponse ne porte donc jamais les secrets qu'on vient d'écrire.
    return reply.code(200).send({ connection: await deps.connexions.get(tenant) });
  });

  /**
   * Débrancher la chaîne (interrupteur « Chaîne » de l'Accueil) : oublie les identifiants, rien d'autre. Les liens
   * et les posts déjà parus gardent leurs boutons, qui passent par notre numéro et l'automation compagnon, pas par
   * la chaîne. Rejouable : déjà débranchée, 200 avec `supprimee: false`.
   */
  app.delete(`${base}/connection`, opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (forbidNonAdmin(req, reply)) return;
    const supprimee = await deps.connexions.supprimer(tenant);
    return reply.code(200).send({ ok: true, supprimee });
  });

  app.post(`${base}/connection/test`, opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (forbidNonAdmin(req, reply)) return;
    const cx = await deps.connexions.getSecrets(tenant);
    if (!cx) return reply.code(409).send({ error: 'aucune connexion enregistree : renseigne les identifiants avant de tester' });
    try {
      // Deux lectures, jamais une ecriture : ce bouton ne publie rien.
      const { organisation, channels } = await essayerIdentifiantsChaine(deps.client, cx);
      await deps.connexions.markVerified(tenant);
      return reply.code(200).send({ ok: true, organisation, channels });
    } catch (err) {
      journaliserDistantChannelsMe(tenant, 'connection_test', err);
      // Message fixe : le corps de la réponse du tiers ne se relaie jamais au client.
      return reply.code(422).send({ ok: false, error: REFUS_IDENTIFIANTS_REFUSES });
    }
  });

  app.get(`${base}/links`, opts, async (req, reply) => {
    return reply.code(200).send(await listerLiensChaine(deps, espaceVerifie(req)));
  });

  app.post(`${base}/links`, opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (forbidNonAdmin(req, reply)) return;
    const r = await creerLienChaine(deps, tenant, req.body);
    return r.ok ? reply.code(201).send({ link: r.lien }) : reply.code(r.statut).send({ error: r.error });
  });

  /**
   * Combien de conversations chaque bouton a démarrées : pas un nombre de clics, car un appui sur un lien `wa.me`
   * ne traverse pas nos serveurs ; on voit le message qui arrive ensuite. Route séparée de `GET /links`, qui sert
   * le composeur à chaque ouverture et n'a pas à relire des messages.
   */
  app.get(`${base}/links/conversations`, opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send(await deps.liens.conversationsParLien(tenant));
  });

  for (const [chemin, allumer] of [['disable', false], ['enable', true]] as const) {
    app.post(`${base}/links/:id/${chemin}`, opts, async (req, reply) => {
      const tenant = espaceVerifie(req);
      if (forbidNonAdmin(req, reply)) return;
      const { id } = req.params as { id: string };
      const r = await basculerLienChaine(deps, tenant, id, allumer);
      return r.ok ? reply.code(200).send({ ok: true }) : reply.code(r.statut).send({ error: r.error });
    });
  }

  app.get(`${base}/posts`, opts, async (req, reply) => {
    return reply.code(200).send(await listerPostsChaine(deps, espaceVerifie(req)));
  });

  app.post(`${base}/posts`, opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (forbidNonAdmin(req, reply)) return;
    const lu = lirePostChaine(req.body);
    if (!lu.ok) return reply.code(lu.statut).send({ error: lu.error });
    const resultat = await deps.publication.publier({ tenantId: tenant, ...lu.post });
    if (resultat.kind === 'publie') {
      return reply.code(201).send({
        post: resultat.post,
        ...(resultat.avertissements.length > 0 ? { avertissements: resultat.avertissements } : {}),
      });
    }
    const r = refusDePublication(resultat.kind);
    return reply.code(r.statut).send({ error: r.error });
  });

  app.post(`${base}/activation-request`, opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    // Le 403 tenant reste prioritaire (il ne coute rien et ne doit pas consommer de quota).
    if (forbidNonAdmin(req, reply)) return;
    const userId = req.auth?.userId ?? null;
    const r = await demanderActivationChaine(deps, tenant, userId, userId ?? req.ip, req.body);
    return r.ok ? reply.code(200).send({ ok: true }) : reply.code(r.statut).send({ error: r.error });
  });
}
