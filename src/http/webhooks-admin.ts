import type { FastifyInstance } from 'fastify';
import type { Guard } from '../auth/middleware';
import { espaceVerifie } from './scope';
import { preparerConfigurationWebhook } from '../webhook-entrant/configuration';
import type {
  IssueCreationWebhook, IssueModificationWebhook, IssueSuppressionWebhook, WebhookInput, WebhookRow,
} from '../webhook-entrant/modele';
import type { AdresseParEspace } from '../agences/adresses';
import { makeJournal, type AuditSink } from '../audit/journal';
import { corpsDuRefus, refus, type Issue } from '../lib/issue';

/**
 * Gestion des webhooks entrants (écran Tools > Webhooks), admin : une URL de webhook est un pouvoir d'écriture
 * sur le CRM et, avec un scénario attaché, un pouvoir d'envoi. La route publique qui reçoit les appels vit dans
 * `webhook-entrant.ts`, montée séparément.
 *
 * Les gestes vivent dans des fonctions que les routes ET les outils de Claude appellent (lot 1 du CSM virtuel, B10,
 * livraison 7a) : `creerWebhook`, `modifierWebhook`, `supprimerWebhook`, `poserSecretWebhook`, `retirerSecretWebhook`,
 * `oublierContenuWebhook`. Une seule vérité, deux traductions (`src/lib/issue.ts`).
 */

export interface WebhooksDep {
  list(tenantId: string): Promise<WebhookRow[]>;
  get(tenantId: string, id: string): Promise<WebhookRow | null>;
  create(tenantId: string, input: WebhookInput): Promise<IssueCreationWebhook>;
  update(tenantId: string, id: string, input: WebhookInput): Promise<IssueModificationWebhook>;
  remove(tenantId: string, id: string): Promise<IssueSuppressionWebhook>;
  /** Renvoie le secret en clair, une seule fois. null = webhook inconnu. */
  rotateSecret(tenantId: string, id: string): Promise<string | null>;
  clearSecret(tenantId: string, id: string): Promise<boolean>;
  forgetPayload(tenantId: string, id: string): Promise<boolean>;
}

export interface WebhooksAdminRouteDeps {
  /**
   * Journal d'audit (les fixtures qui ne l'observent pas passent `journalMuet`). Un webhook est une porte d'entrée :
   * ce qu'un tiers y envoie devient des contacts, et savoir qui l'a ouverte répond aux contacts inattendus.
   * 🔴 Le `detail` ne porte ni le code de l'adresse (ce qui la rend devinable) ni le secret (ce qui l'authentifie).
   */
  audit: AuditSink;
  webhooks: WebhooksDep;
  /** La base publique des adresses de l'espace : l'écran affiche l'URL complète à coller chez le tiers. */
  baseUrl: AdresseParEspace;
}

/** Ce que les gestes d'un webhook demandent : le dépôt, le journal et la base des adresses, ceux de la route. */
export type DepsGestesWebhook = WebhooksAdminRouteDeps;
/** L'auteur d'un geste : la requête de la console, ou l'administrateur au nom de qui Claude ou le oui agit. */
type Auteur = { auth?: { userId: string } };

export const WEBHOOK_INCONNU = 'webhook inconnu';
/** Le refus d'une suppression tant qu'une campagne vivante se nourrit du webhook : la console et le oui le disent pareil. */
export const messageCampagneVivante = (campagne: string): string =>
  `La campagne « ${campagne} » se nourrit de ce webhook. Arrêtez-la avant de supprimer l'adresse.`;
const SCENARIO_INCONNU = 'workflowId inconnu pour ce tenant';

/**
 * L'URL publique complète à donner au tiers. `baseUrl` porte la base entière, préfixe du proxy compris quand il y
 * en a un (`adressesPubliques`) : l'écrire ici donnerait une adresse morte le jour où l'API répond sous son nom.
 */
export function urlPublique(baseUrl: string, code: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/w/${code}`;
}

/** Crée un webhook, par la MÊME fonction pour l'écran et pour Claude. */
export async function creerWebhook(
  deps: DepsGestesWebhook, tenant: string, saisie: unknown, auteur: Auteur,
): Promise<Issue<{ id: string; code: string; url: string; input: WebhookInput }>> {
  const parsed = preparerConfigurationWebhook({ saisie, actuel: null });
  if (!parsed.ok) return refus(400, parsed.error);
  const issue = await deps.webhooks.create(tenant, parsed.input);
  if (issue.kind === 'scenario_inconnu') return refus(400, SCENARIO_INCONNU);
  const { id, code } = issue;
  // Ni `code` ni l'URL : le code est le secret de cette adresse. L'identifiant interne suffit à la retrouver.
  await makeJournal(deps.audit)(tenant, auteur, 'webhook.cree', { kind: 'webhook', id }, { workflowId: parsed.input.workflowId });
  return { ok: true, valeur: { id, code, url: urlPublique(await deps.baseUrl(tenant), code), input: parsed.input } };
}

/**
 * Modifie un webhook : le corps est PARTIEL, fusionné avec l'état relu (le store écrit un état complet, et le mapping se
 * valide contre le dernier contenu reçu). La MÊME fonction pour l'écran, pour Claude et pour le oui d'un admin.
 */
export async function modifierWebhook(
  deps: DepsGestesWebhook, tenant: string, id: string, saisie: unknown, auteur: Auteur,
): Promise<Issue<{ id: string; input: WebhookInput }>> {
  const actuel = await deps.webhooks.get(tenant, id);
  if (!actuel) return refus(404, WEBHOOK_INCONNU);
  const parsed = preparerConfigurationWebhook({ saisie, actuel });
  if (!parsed.ok) return refus(400, parsed.error);
  const issue = await deps.webhooks.update(tenant, id, parsed.input);
  if (issue.kind === 'introuvable') return refus(404, WEBHOOK_INCONNU);
  if (issue.kind === 'scenario_inconnu') return refus(400, SCENARIO_INCONNU);
  await makeJournal(deps.audit)(tenant, auteur, 'webhook.modifie', { kind: 'webhook', id }, { workflowId: parsed.input.workflowId });
  return { ok: true, valeur: { id, input: parsed.input } };
}

/** Supprime un webhook ; refusé tant qu'une campagne vivante s'en nourrit (le store le décide sous verrou). */
export async function supprimerWebhook(deps: DepsGestesWebhook, tenant: string, id: string, auteur: Auteur): Promise<Issue<null>> {
  const issue = await deps.webhooks.remove(tenant, id);
  if (issue.kind === 'introuvable') return refus(404, WEBHOOK_INCONNU);
  if (issue.kind === 'campagne_vivante') {
    return refus(409, messageCampagneVivante(issue.campagne));
  }
  await makeJournal(deps.audit)(tenant, auteur, 'webhook.supprime', { kind: 'webhook', id });
  return { ok: true, valeur: null };
}

/** Pose un secret neuf. Le clair n'est rendu qu'ici, une seule fois, comme une clé d'API. */
export async function poserSecretWebhook(
  deps: DepsGestesWebhook, tenant: string, id: string, auteur: Auteur,
): Promise<Issue<{ secret: string; entete: 'X-Webhook-Secret' }>> {
  const secret = await deps.webhooks.rotateSecret(tenant, id);
  if (secret === null) return refus(404, WEBHOOK_INCONNU);
  // `pose` distingue la pose du retrait sans inventer deux actions.
  await makeJournal(deps.audit)(tenant, auteur, 'webhook.secret_change', { kind: 'webhook', id }, { pose: true });
  return { ok: true, valeur: { secret, entete: 'X-Webhook-Secret' } };
}

export async function retirerSecretWebhook(deps: DepsGestesWebhook, tenant: string, id: string, auteur: Auteur): Promise<Issue<null>> {
  if (!(await deps.webhooks.clearSecret(tenant, id))) return refus(404, WEBHOOK_INCONNU);
  await makeJournal(deps.audit)(tenant, auteur, 'webhook.secret_change', { kind: 'webhook', id }, { pose: false });
  return { ok: true, valeur: null };
}

/** « Oublier ce payload » : le JSON d'un tiers peut porter des données personnelles qu'on n'a pas demandées. */
export async function oublierContenuWebhook(deps: Pick<DepsGestesWebhook, 'webhooks'>, tenant: string, id: string): Promise<Issue<null>> {
  return (await deps.webhooks.forgetPayload(tenant, id)) ? { ok: true, valeur: null } : refus(404, WEBHOOK_INCONNU);
}

export function registerWebhooksAdmin(app: FastifyInstance, deps: WebhooksAdminRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };
  const avecUrl = (base: string) => (w: WebhookRow): WebhookRow & { url: string } => ({ ...w, url: urlPublique(base, w.code) });

  app.get('/tenants/:tenantId/webhooks', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send({ webhooks: (await deps.webhooks.list(tenant)).map(avecUrl(await deps.baseUrl(tenant))) });
  });

  app.get('/tenants/:tenantId/webhooks/:id', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { id } = req.params as { id: string };
    const w = await deps.webhooks.get(tenant, id);
    if (!w) return reply.code(404).send({ error: WEBHOOK_INCONNU });
    return reply.code(200).send({ webhook: avecUrl(await deps.baseUrl(tenant))(w) });
  });

  app.post('/tenants/:tenantId/webhooks', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await creerWebhook(deps, tenant, req.body, req);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    const { id, code, url, input } = r.valeur;
    return reply.code(201).send({ id, code, url, ...input });
  });

  app.patch('/tenants/:tenantId/webhooks/:id', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { id } = req.params as { id: string };
    const r = await modifierWebhook(deps, tenant, id, req.body, req);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send({ id, ...r.valeur.input });
  });

  app.delete('/tenants/:tenantId/webhooks/:id', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { id } = req.params as { id: string };
    const r = await supprimerWebhook(deps, tenant, id, req);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(204).send();
  });

  app.post('/tenants/:tenantId/webhooks/:id/secret', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { id } = req.params as { id: string };
    const r = await poserSecretWebhook(deps, tenant, id, req);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(201).send(r.valeur);
  });

  app.delete('/tenants/:tenantId/webhooks/:id/secret', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { id } = req.params as { id: string };
    const r = await retirerSecretWebhook(deps, tenant, id, req);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(204).send();
  });

  app.delete('/tenants/:tenantId/webhooks/:id/payload', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { id } = req.params as { id: string };
    const r = await oublierContenuWebhook(deps, tenant, id);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(204).send();
  });
}
