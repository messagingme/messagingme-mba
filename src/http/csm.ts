import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { Guard } from '../auth/middleware';
import { TEXTE_CLIENT_MAX, type EssaiConsole, type EtapeTunnel } from '../csm/console/fil';
import {
  accorder, ecrireEssai, ecrireMessage, ecrireOui, ecrireTunnel, unPas, vueDeLaSeance, type DepsPasCsm, type IssueCsm,
} from '../csm/console/pas';
import { ENVELOPPE_AGENCE_EUROS, type CsmDeLAgence } from '../csm/console/agence';
import { elementsHistorique, HISTORIQUE_MAX } from '../csm/console/historique';
import { estNomDeSecret, VALEUR_MASQUEE } from '../mcp/outils-appels';
import { ECRAN_MAX, ETAPES_DU_TUNNEL, ZONES_DU_TUNNEL } from '../../web/lib/partage/tunnel-csm';
import { REFUS_DU_OUI } from '../../web/lib/partage/cibles-console';
import { espaceVerifie } from './scope';

/**
 * LA SÉANCE DU CSM DE LA CONSOLE (lot 4 du CSM virtuel, livraison 4.2) : la séance de l'admin connecté, dans son espace,
 * sous la garde d'ADMIN (le CSM écrit, et les écritures de la console sont aux admins). Chaque requête lit la séance par
 * l'espace ET la personne : un admin n'ouvre pas celle d'un autre. Le navigateur mène la boucle, un pas par requête
 * (`/pas`), tant que la suite est due ; le oui reste le clic de l'admin sur la page du oui, qu'aucune route d'ici ne fait.
 */
export type CsmRouteDeps = DepsPasCsm & {
  /** Le CSM d'une agence (`agence.ts`), `null` sans câblage MCP. L'espace d'une agence en règle a le sien, tous les autres celui de la console. */
  agence: CsmDeLAgence | null;
};

const idSchema = z.string().uuid();
const ecranSchema = z.strictObject({
  cle: z.string().max(64).nullable(),
  chemin: z.string().min(1).max(400),
});
const corpsOuvrir = z.strictObject({ ecran: ecranSchema.optional() }).optional();
const corpsMessage = z.strictObject({ texte: z.string().trim().min(1).max(TEXTE_CLIENT_MAX), ecran: ecranSchema.optional() });
const corpsPas = z.strictObject({ ecran: ecranSchema.optional() }).optional();
const corpsAccord = z.strictObject({ appel_id: z.string().min(1).max(200), accorde: z.boolean() });
/** La recherche dans l'historique (plan 2026-12-21-csm-historique) : absente ou vide, toute la liste. */
const requeteHistorique = z.object({ q: z.string().trim().max(200).optional() });
/**
 * L'essai d'un appel fait dans la console (4.4 f) : ce que le panneau en transmet, jamais les en-têtes ni le corps envoyés.
 * Les bornes suivent ce que la route d'essai rend (un aperçu de 20 000 caractères, 200 chemins) ; le texte que le modèle lit
 * est borné ensuite (`texteDeLEssai`).
 */
const corpsEssai = z.strictObject({
  requete_id: idSchema,
  nom: z.string().trim().max(200),
  non_enregistre: z.boolean(),
  resultat: z.strictObject({
    ok: z.boolean(),
    erreur: z.string().max(2000).optional(),
    httpStatus: z.number().int().min(100).max(599).optional(),
    dureeMs: z.number().int().min(0).max(3_600_000).optional(),
    envoye: z.strictObject({ url: z.string().max(4000), methode: z.string().max(10) }).optional(),
    apercu: z.string().max(20_000).optional(),
    chemins: z.array(z.string().max(300)).max(200).optional(),
  }),
});

/**
 * Le clic de la personne sur un bouton que le CSM a préparé (parité des deux CSM, lot 6) : le bouton d'une page du oui, ou
 * le « Publier » de l'éditeur d'un scénario. Un identifiant seul : ce qui a été fait, le serveur le relit lui-même.
 */
const corpsOui = z.union([
  // `refus` : la page du oui a refusé le clic (son code) ; le serveur relit que rien n'est parti avant de le croire.
  z.strictObject({ go_live_id: idSchema, refus: z.enum(REFUS_DU_OUI).optional() }),
  z.strictObject({ scenario_id: idSchema }),
]);

/**
 * L'adresse d'un essai telle que le modèle la lit : ses paramètres au nom de secret masqués, comme `test_connector_call` la
 * rend à Claude, et jamais d'identifiants glissés dans l'adresse elle-même.
 */
function adresseMasquee(url: string): string {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (estNomDeSecret(k)) u.searchParams.set(k, VALEUR_MASQUEE);
    u.username = '';
    u.password = '';
    return u.toString();
  } catch {
    return 'adresse illisible';
  }
}

/** Une clé de zone de la page du numéro : de la liste fermée, sinon le modèle recevrait une clé qui n'entoure rien. */
const zoneDuTunnel = z.string().max(60).refine((z) => Object.hasOwn(ZONES_DU_TUNNEL, z), 'zone inconnue');
/**
 * L'étape que la page « Connecter WhatsApp » affiche (4.5) : sa clé, ce que la personne y a déjà répondu (les clés de
 * `reponsesDesQuestionsNumero`), la question affichée et ses réponses, ou les boutons de l'issue. Les textes sont ceux de
 * la page, bornés ; ils viennent du navigateur, comme un message de la personne.
 */
export const corpsTunnel = z.strictObject({
  etape: z.enum(ETAPES_DU_TUNNEL),
  deja: z.partialRecord(
    z.enum(['compte', 'application', 'memeNumero', 'variante', 'deploiement', 'fournir', 'numero']),
    z.string().max(40),
  ),
  question: z.strictObject({
    texte: z.string().trim().min(1).max(500),
    precision: z.string().max(1500).nullable(),
    reponses: z.array(z.strictObject({ zone: zoneDuTunnel, libelle: z.string().max(200) })).min(1).max(6),
  }).nullable(),
  boutons: z.array(zoneDuTunnel).max(12),
  // Ce qui se clique à l'écran, lu à l'écran par la console (essai 372). Facultatif : une console d'avant ne l'envoie pas.
  // Une zone que cette API ne connaît pas (une console poussée avant elle) en est ÉCARTÉE, l'étape passe : la refuser
  // entière couperait l'accompagnement de la page à chaque étape (relecture de l'essai 372).
  ecran: z.array(z.strictObject({ zone: z.string().max(60), libelle: z.string().trim().min(1).max(200), choisie: z.boolean() }))
    .max(ECRAN_MAX).transform((zones) => zones.filter((z) => Object.hasOwn(ZONES_DU_TUNNEL, z.zone))).optional(),
});

function etapeDuCorps(c: z.infer<typeof corpsTunnel>): EtapeTunnel {
  const deja = Object.fromEntries(Object.entries(c.deja).filter((e): e is [string, string] => typeof e[1] === 'string'));
  return { etape: c.etape, deja, question: c.question, boutons: c.boutons, ...(c.ecran === undefined ? {} : { ecran: c.ecran }) };
}

function essaiDuCorps(c: z.infer<typeof corpsEssai>): EssaiConsole {
  const r = c.resultat;
  return {
    requete_id: c.requete_id, nom: c.nom, non_enregistre: c.non_enregistre, ok: r.ok,
    statut: r.httpStatus ?? null, duree_ms: r.dureeMs ?? null, erreur: r.erreur ?? null,
    methode: r.envoye?.methode ?? null, adresse: r.envoye ? adresseMasquee(r.envoye.url) : null,
    apercu: r.apercu ?? null, chemins: r.chemins ?? [],
  };
}

/** Ce qu'une issue qui n'est pas `ok` devient en HTTP. */
function refuser(reply: FastifyReply, issue: Exclude<IssueCsm, { issue: 'ok' }>): FastifyReply {
  switch (issue.issue) {
    case 'occupee':
      return reply.code(409).send({ error: 'le CSM travaille encore : la suite part dès qu’il a fini', code: 'occupee' });
    case 'introuvable':
      return reply.code(404).send({ error: 'séance introuvable ou fermée', code: 'introuvable' });
    case 'pleine':
      return reply.code(409).send({ error: 'la séance est longue : fermez-la pour en ouvrir une nouvelle', code: 'pleine' });
    case 'budget':
      return reply.code(402).send({
        error: issue.cause === 'plafond'
          ? 'le plafond de sécurité de l’IA de l’espace est atteint pour ce mois'
          : issue.cause === 'agence'
            ? 'l’accompagnement offert est épuisé et l’IA de cet espace est arrêtée par votre agence : voyez avec elle pour continuer'
          : 'l’accompagnement offert est épuisé et le crédit IA de l’espace est vide : rechargez-le pour continuer',
        code: issue.cause,
      });
    case 'modele':
      return reply.code(502).send({ error: 'le modèle ne répond pas : réessayez dans un instant', code: 'modele' });
    case 'non_demande':
      return reply.code(409).send({ error: 'le CSM n’attend pas ce geste : dites-lui ce qu’il a donné', code: 'non_demande' });
  }
}

export function registerCsm(app: FastifyInstance, { agence, ...deps }: CsmRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };

  /** 🔴 Relu à chaque requête : une agence suspendue en cours de séance perd ses outils au pas suivant. */
  const pour = async (tenantId: string): Promise<DepsPasCsm> => (agence === null || !(await agence.estPour(tenantId)) ? deps : {
    ...deps,
    politique: { mode: 'agence', agence },
    budget: { ...deps.budget, plafondEuros: Math.min(deps.budget.plafondEuros, ENVELOPPE_AGENCE_EUROS) },
  });

  /** L'espace vérifié, la personne connectée et la séance de l'URL ; `null` quand la requête ne les porte pas. */
  const qui = (req: { params: unknown; auth?: { userId?: string } }): { tenantId: string; userId: string; seanceId: string } | null => {
    const userId = req.auth?.userId;
    const id = idSchema.safeParse((req.params as { id?: unknown }).id);
    if (!userId || !id.success) return null;
    return { tenantId: espaceVerifie(req), userId, seanceId: id.data };
  };

  const vue = async (reply: FastifyReply, q: { tenantId: string; userId: string; seanceId: string }, extra: Record<string, unknown> = {}) => {
    const s = await deps.seances.lire(q.tenantId, q.userId, q.seanceId);
    if (s === null) return reply.code(404).send({ error: 'séance introuvable', code: 'introuvable' });
    return reply.send({ seance: await vueDeLaSeance(await pour(s.tenantId), s), ...extra });
  };

  app.post('/tenants/:tenantId/csm/seance', opts, async (req, reply) => {
    const tenantId = espaceVerifie(req);
    const userId = req.auth?.userId;
    if (!userId) return reply.code(401).send({ error: 'authentification requise' });
    const corps = corpsOuvrir.safeParse(req.body ?? undefined);
    if (!corps.success) return reply.code(400).send({ error: 'corps invalide' });
    const s = await deps.seances.ouvrirOuReprendre(tenantId, userId);
    return reply.send({ seance: await vueDeLaSeance(await pour(s.tenantId), s) });
  });

  // L'historique de la personne connectée (plan 2026-12-21-csm-historique) : ses séances seulement, jamais celles d'un
  // autre admin, la recherche faite sur le texte affiché (`elementsHistorique`).
  app.get('/tenants/:tenantId/csm/seances', opts, async (req, reply) => {
    const tenantId = espaceVerifie(req);
    const userId = req.auth?.userId;
    if (!userId) return reply.code(401).send({ error: 'authentification requise' });
    const requete = requeteHistorique.safeParse(req.query ?? {});
    if (!requete.success) return reply.code(400).send({ error: 'une recherche de 200 caractères au plus est attendue' });
    const q = requete.data.q ?? '';
    // Sans recherche, les textes ne voyagent pas : le titre suffit à la liste.
    const lignes = await deps.seances.historique(tenantId, userId, HISTORIQUE_MAX, q !== '');
    return reply.send({ seances: elementsHistorique(lignes, q) });
  });

  app.get('/tenants/:tenantId/csm/seance/:id', opts, async (req, reply) => {
    const q = qui(req);
    if (q === null) return reply.code(404).send({ error: 'séance introuvable', code: 'introuvable' });
    return vue(reply, q);
  });

  app.post('/tenants/:tenantId/csm/seance/:id/message', opts, async (req, reply) => {
    const q = qui(req);
    if (q === null) return reply.code(404).send({ error: 'séance introuvable', code: 'introuvable' });
    const corps = corpsMessage.safeParse(req.body);
    if (!corps.success) return reply.code(400).send({ error: `un message de 1 à ${TEXTE_CLIENT_MAX} caractères est attendu` });
    const r = await ecrireMessage(await pour(q.tenantId), q, corps.data.texte, corps.data.ecran ?? null);
    return r.issue === 'ok' ? vue(reply, q) : refuser(reply, r);
  });

  // L'essai que la personne vient de faire dans la console (4.4 f) : il n'entre que si le dernier message du CSM lie l'appel.
  app.post('/tenants/:tenantId/csm/seance/:id/essai', opts, async (req, reply) => {
    const q = qui(req);
    if (q === null) return reply.code(404).send({ error: 'séance introuvable', code: 'introuvable' });
    const corps = corpsEssai.safeParse(req.body);
    if (!corps.success) return reply.code(400).send({ error: 'essai illisible' });
    const r = await ecrireEssai(await pour(q.tenantId), q, essaiDuCorps(corps.data));
    return r.issue === 'ok' ? vue(reply, q) : refuser(reply, r);
  });

  // L'étape de la page « Connecter WhatsApp » (4.5) : elle n'entre que si le CSM accompagne la page.
  app.post('/tenants/:tenantId/csm/seance/:id/tunnel', opts, async (req, reply) => {
    const q = qui(req);
    if (q === null) return reply.code(404).send({ error: 'séance introuvable', code: 'introuvable' });
    const corps = corpsTunnel.safeParse(req.body);
    if (!corps.success) return reply.code(400).send({ error: 'étape illisible' });
    const r = await ecrireTunnel(await pour(q.tenantId), q, etapeDuCorps(corps.data));
    return r.issue === 'ok' ? vue(reply, q) : refuser(reply, r);
  });

  // Le clic sur un bouton que le CSM a préparé (lot 6) : il n'entre que si le bouton est de cette séance, pas encore
  // transmis, et que le serveur relit qu'il a abouti.
  app.post('/tenants/:tenantId/csm/seance/:id/oui', opts, async (req, reply) => {
    const q = qui(req);
    if (q === null) return reply.code(404).send({ error: 'séance introuvable', code: 'introuvable' });
    const corps = corpsOui.safeParse(req.body);
    if (!corps.success) return reply.code(400).send({ error: 'go_live_id ou scenario_id attendu' });
    const geste = 'go_live_id' in corps.data
      ? { go_live: corps.data.go_live_id, ...(corps.data.refus === undefined ? {} : { refus: corps.data.refus }) }
      : { scenario: corps.data.scenario_id };
    const r = await ecrireOui(await pour(q.tenantId), q, geste);
    return r.issue === 'ok' ? vue(reply, q) : refuser(reply, r);
  });

  app.post('/tenants/:tenantId/csm/seance/:id/pas', opts, async (req, reply) => {
    const q = qui(req);
    if (q === null) return reply.code(404).send({ error: 'séance introuvable', code: 'introuvable' });
    const corps = corpsPas.safeParse(req.body ?? undefined);
    if (!corps.success) return reply.code(400).send({ error: 'corps invalide' });
    const r = await unPas(await pour(q.tenantId), q);
    return r.issue === 'ok' ? vue(reply, q, { suite: r.suite }) : refuser(reply, r);
  });

  app.post('/tenants/:tenantId/csm/seance/:id/accord', opts, async (req, reply) => {
    const q = qui(req);
    if (q === null) return reply.code(404).send({ error: 'séance introuvable', code: 'introuvable' });
    const corps = corpsAccord.safeParse(req.body);
    if (!corps.success) return reply.code(400).send({ error: 'appel_id et accorde attendus' });
    const r = await accorder(await pour(q.tenantId), q, corps.data.appel_id, corps.data.accorde);
    return r.issue === 'ok' ? vue(reply, q) : refuser(reply, r);
  });

  // Rouvrir une séance de l'historique : celle qui était ouverte passe dans l'historique (une seule ouverte par personne).
  app.post('/tenants/:tenantId/csm/seance/:id/rouvrir', opts, async (req, reply) => {
    const q = qui(req);
    if (q === null) return reply.code(404).send({ error: 'séance introuvable', code: 'introuvable' });
    const s = await deps.seances.rouvrir(q.tenantId, q.userId, q.seanceId);
    if (s === null) return reply.code(404).send({ error: 'séance introuvable', code: 'introuvable' });
    return reply.send({ seance: await vueDeLaSeance(await pour(s.tenantId), s) });
  });

  app.post('/tenants/:tenantId/csm/seance/:id/fermer', opts, async (req, reply) => {
    const q = qui(req);
    if (q === null) return reply.code(404).send({ error: 'séance introuvable', code: 'introuvable' });
    const fermee = await deps.seances.fermer(q.tenantId, q.userId, q.seanceId);
    return fermee ? reply.code(204).send() : reply.code(404).send({ error: 'séance introuvable ou déjà fermée', code: 'introuvable' });
  });
}
