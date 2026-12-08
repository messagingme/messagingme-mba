import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Queue } from '../queue/queue';
import { createCampaignWithRecipients } from '../campaign/create';
import { avertissementPalier } from '../meta/palier';
import type { CampaignRepoLike } from '../campaign/create';
import type { CampaignSummary, CampaignDetail, EchecsDeCampagne, PhoneNumberRow, RetryReset } from '../campaign/store.pg';
import { expirationDuRun, lancerCampagne } from '../campaign/lancement';
import { messageManqueCredit, type EstimationCredit } from '../credit-whatsapp/estimation';
import { CODE_REFUS_CREDIT } from '../credit-whatsapp/refus';
import type { WorkflowGraph } from '../workflow/graph';
import { gardeEtendue } from '../auth/middleware';
import type { Guard, PreHandler } from '../auth/middleware';
import { espaceVerifie, nonEmpty } from './scope';
import { preparerCampagne } from './preparation-campagne';
import type { BulkTarget } from '../crm/contact-store.pg';
import { LimiteOffreError, STATUT_REFUS_OFFRE, corpsRefusLimite } from '../offres/refus';
import type { SourceOffres } from '../offres/offre.pg';
import type { AgentStore } from '../agent/agent-store';
import { corpsDuRefus, refus, type Issue } from '../lib/issue';
import type { DepsLancement } from '../campaign/lancement';
import { raisonDuRenvoiFerme } from '../campaign/renvoi';
import { objetOuNull } from '../webhooks/json';
import { makeJournal, type AuditSink } from '../audit/journal';

/**
 * Le corps de `POST /campaigns/:campaignId/run` (CSM, B10, livraison 8c-4), que la parité des champs compare à
 * `launch_campaign` : « Plus tard » donne `scheduledAt`, une date que `Date` sait lire (la console envoie sa forme ISO
 * absolue, en UTC) ; absente ou `null`, la campagne part tout de suite. Un texte d'abord, puis une date lisible, comme avant.
 */
export const corpsLancementCampagne = z.object({
  scheduledAt: z.string({ error: 'scheduledAt invalide (ISO)' })
    .refine((s) => !Number.isNaN(new Date(s).getTime()), { error: 'scheduledAt invalide (date)' })
    .nullish(),
});

/**
 * Ce que les routes lisent et écrivent des campagnes, en plus de ce que la création en a besoin
 * (`CampaignRepoLike`). Toutes ces lectures et écritures sont scopées tenant.
 */
export interface CampagnesDep extends CampaignRepoLike {
  /** 🔴 Le numéro appartient-il à l'espace ? (empêche d'envoyer depuis le numéro d'autrui.) */
  phoneNumberBelongsToTenant(phoneNumberId: string, tenantId: string): Promise<boolean>;
  /** La campagne appartient-elle au tenant ? (scope le run, 404 sinon.) */
  campaignBelongsTo(campaignId: string, tenantId: string): Promise<boolean>;
  /** Arrête une campagne au fil de l'eau (scopée tenant) : elle cesse de prendre les arrivants. */
  stopWebhookCampaign(campaignId: string, tenantId: string): Promise<boolean>;
  /** Suspend une campagne en cours d'envoi (scopée tenant, `running` uniquement). false = elle n'envoyait pas. */
  pauseCampaign(campaignId: string, tenantId: string): Promise<boolean>;
  /** Lève la pause avant d'enfiler le run de reprise (`paused` uniquement, no-op ailleurs). */
  resumeCampaign(campaignId: string, tenantId: string): Promise<boolean>;
  /** Dimensionnement du job de run : débit choisi + nb de destinataires en attente. null si campagne absente.
   *  Sert à calculer l'expireInSeconds du job (éviter qu'un run throttlé long expire et soit rejoué en parallèle). */
  getRunSizing(campaignId: string): Promise<{ ratePerMinute: number | null; pendingCount: number } | null>;
  /** Programme une campagne (draft/paused) pour un lancement futur (scopé tenant). true si programmée. */
  scheduleCampaign(campaignId: string, tenantId: string, scheduledAt: Date): Promise<boolean>;
  /** Annule une programmation (scopé tenant) : la campagne repasse en brouillon. true si annulée. */
  cancelSchedule(campaignId: string, tenantId: string): Promise<boolean>;
  listCampaignSummaries(tenantId: string, opts?: { archived?: boolean }): Promise<CampaignSummary[]>;
  /** Archive une campagne (scopée tenant) : masquée de la liste, conservée en base. true si elle était active. */
  archiveCampaign(campaignId: string, tenantId: string): Promise<boolean>;
  /** Sort une campagne de l'archive (scopée tenant). true si elle y était. */
  unarchiveCampaign(campaignId: string, tenantId: string): Promise<boolean>;
  /** Supprime pour de bon une campagne jamais lancée (scopée tenant). false si la garde métier refuse. */
  deleteDraftCampaign(campaignId: string, tenantId: string): Promise<boolean>;
  getCampaignDetail(campaignId: string, tenantId: string): Promise<CampaignDetail | null>;
  /** Renvoi d'un destinataire en échec de variable de template : re-résout sur le contact à jour + remet en
  *  pending. Résultat discriminé (queued/not_found/not_retryable/missing_var/conflict). */
  resetRecipientForRetry(tenantId: string, campaignId: string, recipientId: string): Promise<RetryReset>;
  listPhoneNumbers(tenantId: string): Promise<PhoneNumberRow[]>;
}

export interface CampaignRouteDeps {
  repo: CampagnesDep;
  queue: Queue;
  /**
   * Palier d'envoi du numéro de l'espace (`messaging_limit_tier`), pour avertir avant un lancement trop gros.
   * Une panne de lecture ne doit jamais empêcher de créer une campagne, d'où le repli silencieux côté appelant.
   */
  getMessagingLimitTier(tenantId: string): Promise<string | null>;
  /**
   * Brouillons de composition (une campagne qu'on est en train d'écrire), sans rapport avec
   * `campaigns.status = 'draft'`, qui est une campagne complète et non lancée.
   */
  drafts: {
    list(tenantId: string): Promise<Array<{ id: string; name: string; state: Record<string, unknown>; updatedAt: Date }>>;
    create(tenantId: string, name: string, state: Record<string, unknown>): Promise<{ id: string; name: string; state: Record<string, unknown>; updatedAt: Date }>;
    update(tenantId: string, id: string, name: string, state: Record<string, unknown>): Promise<boolean>;
    remove(tenantId: string, id: string): Promise<boolean>;
  };
  contacts: {
    /**
     * Résout une cible (filtres + exclusions, ou identifiants) en liste d'identifiants, dans la base : le
     * navigateur n'a pas à rapatrier puis renvoyer des dizaines de milliers d'identifiants dans un corps plafonné
     * à 1 Mo.
     */
    contactIdsForTarget(tenantId: string, target: BulkTarget, limite?: number): Promise<string[]>;
  };
  /**
   * Les identifiants de tous les contacts de l'espace, bornés à `plafond + 1`. On résout une fois, et ce sont
   * exactement ceux-là que la campagne emporte : compter puis charger plus tard laisserait un import concurrent
   * faire partir la campagne au-dessus du plafond validé. Le `+ 1` distingue « pile au plafond » de « au-dessus ».
   * Cela borne aussi la mémoire.
   */
  identifiantsDeTousLesContacts(tenantId: string, limite: number): Promise<string[]>;
  /** Plafond de destinataires (le câblage passe la configuration, défaut de `src/campaign/plafond.ts`). */
  plafondDestinataires: number;
  rcs: {
    /**
     * 🔴 L'agent RCS appartient-il au tenant ? Même garde que pour le numéro : le partenaire RBM est global,
     * donc sans elle un tenant enverrait sous la marque d'un autre.
     */
    belongsToTenant(agentId: string, tenantId: string): Promise<boolean>;
    /** Agents RCS du tenant (sélecteur de l'assistant). */
    listForTenant(tenantId: string): Promise<Array<{ agentId: string; brandName: string; status: string }>>;
  };
  /**
   * Le modèle de mail appartient-il à l'espace (et n'est-il pas supprimé) ? Garde d'un étage e-mail, comme
   * `rcs.belongsToTenant` : sans elle, un identifiant inconnu lèverait 23503 sur la clé étrangère (500).
   */
  emailTemplateBelongsToTenant(templateId: string, tenantId: string): Promise<boolean>;
  /**
   * Le webhook entrant appartient-il à l'espace, et est-il actif ? Garde d'une campagne au fil de l'eau : sans
   * elle on brancherait une campagne sur l'adresse d'un autre espace.
   */
  webhookUsableByTenant(webhookId: string, tenantId: string): Promise<boolean>;
  /**
   * Graphe du workflow du tenant (campagne workflow). null si inconnu/autre tenant (le scope tenant vaut le
   * contrôle de propriété : un workflow d'un autre tenant renvoie null -> 400). Sert aussi à vérifier que le
   * bloc d'entrée est bien un envoi de template.
   */
  getWorkflowGraph(workflowId: string, tenantId: string): Promise<WorkflowGraph | null>;
  /**
   * 🔴 Les agents IA de l'espace (le magasin entier, `byId` scopée `tenant_id = $1`) : l'agent qu'un étage désigne comme
   * répondeur (migration 0263) doit être un agent ACTIF de CET espace, et la clé étrangère ne scope pas l'espace.
   * Même garde que `rcs.belongsToTenant` et `getWorkflowGraph`, sur la quatrième chose qu'un étage peut nommer.
   */
  agents: Pick<AgentStore, 'byId'>;
  /**
   * L'offre de l'espace (lot 6, B2a) : sans `scenarios`, une campagne (ou un étage) qui démarre un scénario est refusée
   * à la création (402) ; sinon elle partirait, et chaque destinataire finirait « Scénario non démarré ».
   */
  offres: SourceOffres;
  /** Débit par défaut (msg/min, 0 = opt-out) des campagnes sans ratePerMinute. Doit être le même que celui
  *  injecté au worker (config.CAMPAIGN_DEFAULT_RATE_PER_MINUTE), pour que l'estimation d'expiration et le
  *  throttle réel voient le même débit. */
  defaultRatePerMinute: number;
  /** Le plus bas des plafonds de canal, pour estimer une durée sans connaître le canal (`plafondLePlusBas`).
  *  Le frein réel est posé par `run-job`, qui lit le canal. */
  plafondLePlusBas: number;
  /**
   * Les modèles du mois au lancement (lot 6) : la limite de l'offre, ce qu'il en reste, et combien de modèles la campagne
   * enverrait (ses destinataires en attente sur un étage WhatsApp à modèle, hors scénario). `null` = sans limite. Une
   * ESTIMATION pour refuser tôt : la décision qui fait foi reste à l'envoi (`src/meta/factory.ts`). Requise : les
   * fixtures disent leur hypothèse (`campagnesInertes` : sans limite).
   */
  modelesDuLancement(tenantId: string, campaignId: string): Promise<{ max: number; reste: number; demandes: number } | null>;
  /** Le Crédit WhatsApp au lancement (tâche 6) : `null` hors de la ligne ou en open bar (`DepsLancement`). */
  creditDuLancement(tenantId: string, campaignId: string): Promise<EstimationCredit | null>;
  /**
   * Le journal d'audit (lot J2) : lancer, programmer, suspendre, arrêter et supprimer une campagne y laissent leur ligne,
   * après le succès seulement. Depuis Claude, l'outil laisse déjà la sienne (`mcp.ecriture`) : la ligne s'écrit ici, à
   * la route de la console, jamais dans `lancerCampagne` que les deux partagent.
   */
  audit: AuditSink;
}

/**
 * Les campagnes de l'espace, ou celles de l'archive (la route `GET` et `list_campaigns`, B10, livraison 5a). Les fonctions
 * ci-dessous sont les logiques des routes, que la route et l'outil MCP appellent : jamais deux implémentations.
 */
export async function listerCampagnes(deps: { repo: Pick<CampagnesDep, 'listCampaignSummaries'> }, tenant: string, archived: boolean): Promise<CampaignSummary[]> {
  return deps.repo.listCampaignSummaries(tenant, { archived });
}

/** Le détail d'une campagne : sa chaîne, ses variables, ses destinataires (la route `GET /:campaignId` et `get_campaign`). */
export async function detailCampagne(deps: { repo: Pick<CampagnesDep, 'getCampaignDetail'> }, tenant: string, campaignId: string): Promise<Issue<CampaignDetail>> {
  const detail = await deps.repo.getCampaignDetail(campaignId, tenant);
  return detail ? { ok: true, valeur: detail } : refus(404, 'campagne inconnue');
}

/**
 * Les destinataires en échec d'une campagne, page par page (lot « parité du lot 1 », point 2) : `list_campaign_failures`,
 * qui atteint ceux que la fiche ne montre pas (ses 500 premières lignes) et que `get_campaign` coupe (les 100 premiers).
 */
export async function echecsDeCampagne(
  deps: { repo: { listFailedRecipients(campaignId: string, tenantId: string, apres: string | null, limite: number): Promise<EchecsDeCampagne | null> } },
  tenant: string, campaignId: string, apres: string | null, limite: number,
): Promise<Issue<EchecsDeCampagne>> {
  const page = await deps.repo.listFailedRecipients(campaignId, tenant, apres, limite);
  return page ? { ok: true, valeur: page } : refus(404, 'campagne inconnue');
}

/**
 * Arrêter pour de bon une campagne au fil de l'eau, son seul point final (la route `POST .../stop` et l'action `stop` de
 * `control_campaign`) : elle passe en `completed`, plus rien ne l'alimente, son historique reste. 404 sur une campagne
 * ordinaire ou déjà arrêtée.
 */
export async function arreterCampagne(deps: { repo: Pick<CampagnesDep, 'stopWebhookCampaign'> }, tenant: string, campaignId: string): Promise<Issue<{ stopped: true; campaignId: string }>> {
  return (await deps.repo.stopWebhookCampaign(campaignId, tenant)) ? { ok: true, valeur: { stopped: true, campaignId } } : refus(404, 'campagne non arrêtable');
}

/**
 * Archiver une campagne, ou la sortir de l'archive (les routes `POST .../archive` et `.../unarchive`, et
 * `archive_campaign`). L'appartenance est contrôlée d'abord : seule façon de distinguer « pas à toi » (404) de « pas dans
 * le bon état ». Archiver une campagne déjà archivée n'est pas une erreur : l'état visé est atteint, et la garde
 * `archived_at is null` du store ne réécrit pas l'horodatage.
 */
export async function archiverCampagne(
  deps: { repo: Pick<CampagnesDep, 'campaignBelongsTo' | 'archiveCampaign' | 'unarchiveCampaign'> }, tenant: string, campaignId: string, archiver: boolean,
): Promise<Issue<{ archived: boolean; campaignId: string }>> {
  if (!(await deps.repo.campaignBelongsTo(campaignId, tenant))) return refus(404, 'campagne inconnue');
  if (archiver) await deps.repo.archiveCampaign(campaignId, tenant);
  else await deps.repo.unarchiveCampaign(campaignId, tenant);
  return { ok: true, valeur: { archived: archiver, campaignId } };
}

/**
 * 🔴 Supprimer pour de bon une campagne jamais lancée (la route `DELETE` et `delete_campaign`) : une campagne partie porte
 * l'historique des analytics, elle s'archive. 409 quand la garde refuse, pour proposer l'archivage à la place.
 */
export async function supprimerCampagne(deps: { repo: Pick<CampagnesDep, 'campaignBelongsTo' | 'deleteDraftCampaign'> }, tenant: string, campaignId: string): Promise<Issue<{ deleted: true; campaignId: string }>> {
  if (!(await deps.repo.campaignBelongsTo(campaignId, tenant))) return refus(404, 'campagne inconnue');
  if (!(await deps.repo.deleteDraftCampaign(campaignId, tenant))) return refus(409, 'campagne déjà lancée : elle ne peut être qu\'archivée');
  return { ok: true, valeur: { deleted: true, campaignId } };
}

/**
 * Renvoyer à un destinataire en échec de variable de template, après correction du contact (la route `POST .../retry`, et
 * le clic du oui que prépare `retry_campaign_recipient`) : on re-résout le paramMapping sur le contact à jour et on remet le
 * destinataire à `pending` (même chemin d'envoi), puis on enfile un run. Gardes : famille de codes variables, statut
 * `failed`, appartenance à l'espace. 422 si la variable manque toujours.
 */
export async function renvoyerDestinataire(
  deps: DepsLancement & { repo: Pick<CampagnesDep, 'resetRecipientForRetry'> }, tenant: string, campaignId: string, recipientId: string,
): Promise<Issue<{ enqueued: true; recipientId: string }>> {
  const r = await deps.repo.resetRecipientForRetry(tenant, campaignId, recipientId);
  if (r.result === 'not_found') return refus(404, 'destinataire inconnu');
  if (r.result === 'not_retryable') return refus(409, 'destinataire non renvoyable (pas un échec de variable de template)');
  if (r.result === 'missing_var') return refus(422, 'variable de template toujours manquante', { missing: r.missing });
  if (r.result === 'conflict') return refus(409, 'destinataire déjà repris');
  // 🔴 Une campagne ni en cours ni terminée : son run enverrait toute son attente, ou rien (`src/campaign/renvoi.ts`).
  if (r.result === 'campagne_fermee') return refus(409, raisonDuRenvoiFerme(r.statut, r.webhookId), { code: 'campagne_fermee' });
  // queued : enfile un run (le destinataire redevenu pending est renvoyé par runCampaign avec les valeurs corrigées).
  await enfilerRunDeCampagne(deps, tenant, campaignId);
  return { ok: true, valeur: { enqueued: true, recipientId } };
}

/**
 * Enfile le run d'une campagne, avec son expiration (sinon un run long expiré serait rejoué en parallèle) et le groupe de
 * son espace (un renvoi ne doit pas échapper au plafond par espace) : le renvoi, et sa reprise au oui (B10, livraison 5a).
 */
export async function enfilerRunDeCampagne(deps: DepsLancement, tenant: string, campaignId: string): Promise<void> {
  const expireInSeconds = await expirationDuRun(deps, campaignId);
  await deps.queue.enqueue('campaign-run', { campaignId }, { ...(expireInSeconds ? { expireInSeconds } : {}), groupId: tenant });
}

/** Routes de campagne : lecture (liste/détail/numéros), création et déclenchement du run. */
export function registerCampaigns(app: FastifyInstance, deps: CampaignRouteDeps, garde: Guard, limiteCouteuse?: PreHandler): void {
  const opts = { preHandler: garde };
  // Garde des routes coûteuses : la garde habituelle plus le plafond par espace (chaîne aplatie).
  const couteux = gardeEtendue(garde, limiteCouteuse);
  const journal = makeJournal(deps.audit);
  const cible = (campaignId: string) => ({ kind: 'campagne', id: campaignId });

  /**
   * Brouillons de composition : aucun effet d'envoi (un nom et l'état d'un écran), mais admin comme tout ce
   * groupe, un brouillon étant une campagne en devenir.
   */
  const drafts = deps.drafts;
  /** Nom d'un brouillon : non vide et borné. Le nom sert d'étiquette, il n'est jamais interprété. */
  const lireNom = (body: unknown): string | null => {
    const n = (body as { name?: unknown } | null)?.name;
    if (!nonEmpty(n)) return null;
    const nom = (n as string).trim();
    return nom.length <= 200 ? nom : null;
  };
  /** État de l'écran : un objet, jamais un tableau ni un scalaire. Absent -> objet vide. */
  const lireEtat = (body: unknown): Record<string, unknown> | null => {
    const s = (body as { state?: unknown } | null)?.state;
    if (s === undefined || s === null) return {};
    if (typeof s !== 'object' || Array.isArray(s)) return null;
    return s as Record<string, unknown>;
  };

  app.get('/tenants/:tenantId/campaign-drafts', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send({ drafts: await drafts.list(tenant) });
  });

  app.post('/tenants/:tenantId/campaign-drafts', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const nom = lireNom(req.body);
    if (nom === null) return reply.code(400).send({ error: 'name requis (texte non vide, 200 caractères max)' });
    const etat = lireEtat(req.body);
    if (etat === null) return reply.code(400).send({ error: 'state invalide (objet)' });
    return reply.code(201).send({ draft: await drafts.create(tenant, nom, etat) });
  });

  app.put('/tenants/:tenantId/campaign-drafts/:draftId', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const nom = lireNom(req.body);
    if (nom === null) return reply.code(400).send({ error: 'name requis (texte non vide, 200 caractères max)' });
    const etat = lireEtat(req.body);
    if (etat === null) return reply.code(400).send({ error: 'state invalide (objet)' });
    const { draftId } = req.params as { draftId: string };
    // 🔴 404 et non création : un identifiant inconnu vient d'un brouillon supprimé ou d'un autre espace. Créer à
    // la volée sèmerait des brouillons chez autrui en devinant des identifiants.
    const maj = await drafts.update(tenant, draftId, nom, etat);
    if (!maj) return reply.code(404).send({ error: 'brouillon inconnu' });
    return reply.code(200).send({ updated: true, draftId });
  });

  app.delete('/tenants/:tenantId/campaign-drafts/:draftId', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { draftId } = req.params as { draftId: string };
    const supprime = await drafts.remove(tenant, draftId);
    if (!supprime) return reply.code(404).send({ error: 'brouillon inconnu' });
    return reply.code(200).send({ deleted: true, draftId });
  });

  app.get('/tenants/:tenantId/campaigns', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    // `?archived=1` bascule sur la corbeille. Valeur venue de la query string, donc `unknown` : on n'accepte que
    // les deux formes explicites, tout le reste (y compris 'false', '0', 'oui') vaut « campagnes actives ».
    const q = (req.query ?? {}) as { archived?: unknown };
    const archived = q.archived === '1' || q.archived === 'true';
    return reply.code(200).send({ campaigns: await listerCampagnes(deps, tenant, archived) });
  });

  app.get('/tenants/:tenantId/campaigns/:campaignId', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { campaignId } = req.params as { campaignId: string };
    const r = await detailCampagne(deps, tenant, campaignId);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  app.get('/tenants/:tenantId/phone-numbers', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send({ phoneNumbers: await deps.repo.listPhoneNumbers(tenant) });
  });

  // Agents RCS de l'espace, pour le sélecteur de l'assistant de campagne, à côté du listage des numéros Meta :
  // même besoin (« depuis quoi j'envoie ? »), même garde. Un espace sans agent RCS rend une liste vide.
  app.get('/tenants/:tenantId/rcs-agents', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send({ agents: await deps.rcs.listForTenant(tenant) });
  });

  app.post('/tenants/:tenantId/campaigns', opts, async (req, reply) => {
    const effectiveTenant = espaceVerifie(req);

    const prepared = await preparerCampagne(req.body, effectiveTenant, deps);
    if (!prepared.ok) return reply.code(prepared.status).send(prepared.body);

    const result = await createCampaignWithRecipients(prepared.input, deps.repo);
    // Avertissement de palier : dit avant ce que le moteur gère après (pause sur un code de plafond). Au mieux :
    // une lecture en échec n'empêche pas de créer la campagne, elle n'ajoute qu'un message.
    let avertissement: string | undefined;
    try {
      avertissement = avertissementPalier(await deps.getMessagingLimitTier(effectiveTenant), result.recipientCount);
    } catch { /* le palier est un confort, pas une condition */ }
    return reply.code(201).send({ ...result, ...(avertissement ? { avertissement } : {}) });
  });

  /**
   * 🔴 Sous `/tenants/:tenantId`, comme toute route d'espace : les étapes de montage (isolation, puis offre) suivent
   * le CHEMIN, pas la classe du module. Hors de ce préfixe, le lancement échappait à l'étape d'offre.
   */
  app.post('/tenants/:tenantId/campaigns/:campaignId/run', couteux, async (req, reply) => {
    const { campaignId } = req.params as { campaignId: string };
    const authTenant = espaceVerifie(req);
    // « Plus tard » : un scheduledAt (ISO absolu UTC) programme au lieu de lancer ; le sweeper enfilera le run à
    // l'échéance. Le corps se lit d'abord : un scheduledAt mal formé est une erreur de l'appelant (400), quelle que soit
    // la campagne visée. Le reste, appartenance comprise, est `lancerCampagne`, que l'assistant appelle aussi. Le corps se
    // lit par `corpsLancementCampagne` (B10, 8c-4) ; un corps qui n'est pas un objet se lit comme un objet vide.
    const lu = corpsLancementCampagne.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) return reply.code(400).send({ error: lu.error.issues[0]?.message ?? 'scheduledAt invalide (ISO)' });
    const quand = lu.data.scheduledAt === undefined || lu.data.scheduledAt === null ? null : new Date(lu.data.scheduledAt);
    const issue = await lancerCampagne(deps, authTenant, campaignId, quand);
    if (issue.ok) {
      await ('programmee' in issue
        ? journal(authTenant, req, 'campagne.programmee', cible(campaignId), { programmeeLe: issue.programmee.toISOString() })
        // « Reprendre » une campagne suspendue passe par la même route : la ligne le dit.
        : journal(authTenant, req, issue.reprise ? 'campagne.reprise' : 'campagne.lancee', cible(campaignId)));
      return 'programmee' in issue
        ? reply.code(202).send({ scheduled: true, campaignId, scheduledAt: issue.programmee.toISOString() })
        : reply.code(202).send({ enqueued: true, campaignId });
    }
    switch (issue.raison) {
      // 🔴 Scope espace : 404 si la campagne n'appartient pas à l'appelant (pas d'IDOR entre espaces).
      case 'inconnue': return reply.code(404).send({ error: 'campagne inconnue' });
      case 'date_passee': return reply.code(400).send({ error: 'scheduledAt doit être dans le futur' });
      case 'non_programmable': return reply.code(409).send({ error: 'campagne non programmable (déjà en cours/terminée)' });
      case 'limite': {
        const refus = corpsRefusLimite(new LimiteOffreError(authTenant, 'envoisModelesMois', issue.max));
        return reply.code(STATUT_REFUS_OFFRE).send({ ...refus, reste: issue.reste, demandes: issue.demandes });
      }
      // 402 comme le refus d'un envoi par la garde ; la campagne reste en brouillon, rien n'est parti.
      case 'credit_whatsapp':
        return reply.code(402).send({
          error: messageManqueCredit(issue.manqueMicroEur), code: CODE_REFUS_CREDIT.solde,
          manqueMicroEur: issue.manqueMicroEur, montantMicroEur: issue.montantMicroEur,
        });
    }
  });

  /**
   * Renvoi d'un destinataire en échec de variable de template, après correction du contact : on re-résout le
   * paramMapping sur le contact à jour et on remet le destinataire à `pending` (même chemin d'envoi). Gardes :
   * famille de codes variables, statut `failed`, appartenance à l'espace. 422 si la variable manque toujours.
   */
  app.post('/tenants/:tenantId/campaigns/:campaignId/recipients/:recipientId/retry', opts, async (req, reply) => {
    const authTenant = espaceVerifie(req);
    const { campaignId, recipientId } = req.params as { campaignId: string; recipientId: string };
    const r = await renvoyerDestinataire(deps, authTenant, campaignId, recipientId);
    return r.ok ? reply.code(202).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  /**
   * Suspend une campagne en cours d'envoi : l'arrêt d'urgence d'un mauvais ciblage. Ce qui est parti reste parti ;
   * le run en vol sort à sa prochaine relecture de statut, et les destinataires non traités restent `pending` pour
   * « Reprendre ». 404 « inconnue » et 409 « n'envoie pas » sont distincts : l'appartenance est contrôlée d'abord.
   */
  app.post('/tenants/:tenantId/campaigns/:campaignId/pause', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { campaignId } = req.params as { campaignId: string };
    if (!(await deps.repo.campaignBelongsTo(campaignId, tenant))) {
      return reply.code(404).send({ error: 'campagne inconnue' });
    }
    const ok = await deps.repo.pauseCampaign(campaignId, tenant);
    // 409 et pas 5xx : c'est un message destiné à l'opérateur (Cloudflare remplacerait le corps d'une 5xx).
    if (!ok) return reply.code(409).send({ error: "campagne non suspendable (elle n'est pas en cours d'envoi)" });
    await journal(tenant, req, 'campagne.suspendue', cible(campaignId));
    return reply.code(200).send({ paused: true, campaignId });
  });

  // Annule une campagne programmée : elle repasse en brouillon (le job différé n'a jamais été enfilé, rien à tuer).
  app.post('/tenants/:tenantId/campaigns/:campaignId/cancel-schedule', opts, async (req, reply) => {
    const { campaignId } = req.params as { campaignId: string };
    const authTenant = espaceVerifie(req);
    const ok = await deps.repo.cancelSchedule(campaignId, authTenant);
    if (!ok) return reply.code(404).send({ error: 'campagne non programmée' });
    await journal(authTenant, req, 'campagne.programmation_annulee', cible(campaignId));
    return reply.code(200).send({ cancelled: true, campaignId });
  });

  /**
   * Arrêt d'une campagne au fil de l'eau, son seul point final : elle passe en `completed`, plus rien ne
   * l'alimente, son historique reste. 404 sur une campagne ordinaire ou déjà arrêtée.
   */
  app.post('/tenants/:tenantId/campaigns/:campaignId/stop', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { campaignId } = req.params as { campaignId: string };
    const r = await arreterCampagne(deps, tenant, campaignId);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    await journal(tenant, req, 'campagne.arretee', cible(campaignId));
    return reply.code(200).send(r.valeur);
  });

  // Archivage : masque la campagne de la liste sans rien effacer. Les trois routes ci-dessous contrôlent
  // l'appartenance avant d'agir : seule façon de distinguer « pas à toi » (404) de « pas dans le bon état ».
  app.post('/tenants/:tenantId/campaigns/:campaignId/archive', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { campaignId } = req.params as { campaignId: string };
    const r = await archiverCampagne(deps, tenant, campaignId, true);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  app.post('/tenants/:tenantId/campaigns/:campaignId/unarchive', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { campaignId } = req.params as { campaignId: string };
    const r = await archiverCampagne(deps, tenant, campaignId, false);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  // 🔴 Suppression définitive, réservée aux campagnes qui n'ont jamais rien envoyé : une campagne partie porte
  // l'historique des analytics, elle s'archive. 409 quand la garde refuse, pour proposer l'archivage à la place.
  app.delete('/tenants/:tenantId/campaigns/:campaignId', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { campaignId } = req.params as { campaignId: string };
    const r = await supprimerCampagne(deps, tenant, campaignId);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    await journal(tenant, req, 'campagne.supprimee', cible(campaignId));
    return reply.code(200).send(r.valeur);
  });
}
