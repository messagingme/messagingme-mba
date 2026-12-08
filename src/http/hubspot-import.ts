import type { FastifyInstance } from 'fastify';
import type { Guard } from '../auth/middleware';
import { ReconsentRequiredError } from '../crm/hubspot-service';
import type { ContactsDeListeHubspot, HubspotList, ImportListeHubspot } from '../crm/hubspot-service';
import { espaceVerifie, nonEmpty } from './scope';
import { makeJournal, type AuditSink, type Journal } from '../audit/journal';

export interface HubspotImportRouteDeps {
  /**
   * Accès aux listes HubSpot : `enabled` = réglage « Campagnes via données HubSpot », `paused` = un numéro de
   * l'espace est en pause (la pause suspend aussi ces campagnes). La route distingue les deux causes dans son message.
   */
  listsAccess(tenantId: string): Promise<{ enabled: boolean; paused: boolean }>;
  /** Liste les listes HubSpot du portail (peut lever ReconsentRequiredError). */
  fetchLists(tenantId: string, query?: string): Promise<HubspotList[]>;
  /** Les contacts d'une liste, lus chez le connecteur, premier temps de l'import (peut lever ReconsentRequiredError). */
  lireListe(tenantId: string, listId: string): Promise<ContactsDeListeHubspot>;
  /**
   * Combien des plus anciens contacts l'import de ces contacts effacerait (« le plus ancien laisse sa place »), 0 sans
   * l'option : le calcul de l'import d'un CSV (`remplacementPour`), sur les numéros que l'import normalise.
   */
  effacements(tenantId: string, liste: ContactsDeListeHubspot): Promise<number>;
  /** Importe ces contacts (opt-in accordé, source `hubspot_list`, mais un STOP reste un STOP ; tag HubSpot), second temps. */
  importerListe(tenantId: string, liste: ContactsDeListeHubspot, listName: string): Promise<ImportListeHubspot>;
  /**
   * Le journal d'audit (lot J2) : l'identifiant HubSpot de la liste et les nombres du rapport, jamais son nom (il peut nommer
   * une personne) ni un contact.
   */
  audit: AuditSink;
}

/** Ce que l'écran et l'outil `list_hubspot_lists` lisent des listes du portail. */
export type ListesHubspotVue =
  | { available: false; reason?: 'paused' }
  | { available: true; lists: HubspotList[] }
  | { available: true; reason: 'reconsent_required'; reconsentUrl: string; lists: [] };

/**
 * LES LISTES DU PORTAIL (`GET .../hubspot/lists`, et l'outil `list_hubspot_lists`, livraison 7.10 du CSM). Indisponibles :
 * le connecteur n'est pas touché (aucun appel réseau), et la pause se distingue du réglage éteint (`reason: 'paused'`) pour
 * un message honnête. Une lecture des listes non accordée rend le lien de ré-autorisation ; toute autre panne LÈVE.
 */
export async function lireListesHubspot(deps: HubspotImportRouteDeps, tenant: string, query?: string): Promise<ListesHubspotVue> {
  const { enabled, paused } = await deps.listsAccess(tenant);
  if (!enabled || paused) return { available: false, ...(enabled && paused ? { reason: 'paused' as const } : {}) };
  try {
    return { available: true, lists: await deps.fetchLists(tenant, query) };
  } catch (err) {
    if (err instanceof ReconsentRequiredError) return { available: true, reason: 'reconsent_required', reconsentUrl: err.reconsentUrl, lists: [] };
    throw err;
  }
}

/** L'issue d'un import de liste, dans les mots de la route ; l'outil la traduit. */
export type IssueImportListeHubspot =
  | { ok: true; valeur: ImportListeHubspot & { effaces: number } }
  | {
      ok: false; statut: 400 | 409;
      corps: { error: string; reason?: 'paused'; reconsentUrl?: string; effacements?: number };
    };

/**
 * L'IMPORT D'UNE LISTE (`POST .../hubspot/import`, et l'outil `import_hubspot_list`, livraison 7.10 du CSM), dans cet ordre :
 * le réglage « listes » et la pause, l'identifiant de la liste, ses contacts lus chez le connecteur, puis leur import et sa
 * ligne au journal d'audit. `effacementsAcceptes` : un nombre pour l'outil, qui compte AVANT d'écrire combien des plus
 * anciens contacts l'import effacerait, sur les MÊMES contacts qu'il importe, et refuse au-delà de ce que le client a
 * accepté ; `null` pour la console, qui n'annonce rien (jaune au backlog, `todo.md`).
 */
export async function importerListeHubspot(
  deps: HubspotImportRouteDeps, tenant: string, b: { listId?: unknown; listName?: unknown },
  acteur: Parameters<Journal>[1], effacementsAcceptes: number | null,
): Promise<IssueImportListeHubspot> {
  const { enabled, paused } = await deps.listsAccess(tenant);
  if (!enabled || paused) {
    return enabled && paused
      ? { ok: false, statut: 409, corps: { error: 'synchronisation HubSpot en pause', reason: 'paused' } }
      : { ok: false, statut: 409, corps: { error: 'import HubSpot désactivé' } };
  }
  if (!nonEmpty(b.listId)) return { ok: false, statut: 400, corps: { error: 'listId requis' } };
  const listId = b.listId.trim();
  const listName = nonEmpty(b.listName) ? b.listName.trim().slice(0, 120) : listId;
  try {
    const liste = await deps.lireListe(tenant, listId);
    const effaces = effacementsAcceptes === null ? 0 : await deps.effacements(tenant, liste);
    if (effacementsAcceptes !== null && effaces > effacementsAcceptes) {
      return { ok: false, statut: 409, corps: { error: 'effacements_a_accepter', effacements: effaces } };
    }
    const r = await deps.importerListe(tenant, liste, listName);
    // L'identifiant vient du corps : borné avant d'entrer dans `target_id`, que la rétention des contacts ne purge jamais.
    await makeJournal(deps.audit)(tenant, acteur, 'hubspot.import', { kind: 'liste_hubspot', id: listId.slice(0, 64) }, {
      crees: r.report.created, misAJour: r.report.updated, ignores: r.report.skipped, sansTelephone: r.skippedNoPhone, tronque: r.truncated,
    });
    return { ok: true, valeur: { ...r, effaces } };
  } catch (err) {
    if (err instanceof ReconsentRequiredError) return { ok: false, statut: 409, corps: { error: 'reconsent_required', reconsentUrl: err.reconsentUrl } };
    throw err;
  }
}

/**
 * Import de listes HubSpot comme destinataires (3e source de campagne). Admin-only via `garde`. Tenant du JWT.
 * Proxifie le connecteur mm-hubspot (canal service signé). Toggle OFF -> `available:false` sans aucun appel réseau.
 */
export function registerHubspotImport(app: FastifyInstance, deps: HubspotImportRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };

  app.get('/tenants/:tenantId/hubspot/lists', opts, async (req, reply) => {
    const q = (req.query as { query?: unknown }).query;
    return reply.code(200).send(await lireListesHubspot(deps, espaceVerifie(req), nonEmpty(q) ? q.trim() : undefined));
  });

  app.post('/tenants/:tenantId/hubspot/import', opts, async (req, reply) => {
    const r = await importerListeHubspot(deps, espaceVerifie(req), (req.body ?? {}) as { listId?: unknown; listName?: unknown }, req, null);
    if (!r.ok) return reply.code(r.statut).send(r.corps);
    const { report, truncated, skippedNoPhone, tags } = r.valeur;
    return reply.code(200).send({ ...report, truncated, skippedNoPhone, tags });
  });
}
