import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Guard } from '../auth/middleware';
import type { TagCount } from '../crm/tag-store.pg';
import { espaceVerifie, nonEmpty } from './scope';
import { objetOuNull } from '../webhooks/json';
import { normaliserEtiquette } from '../crm/poser-etiquette';

export interface TagsRouteDeps {
  listDistinct(tenantId: string): Promise<TagCount[]>;
  create(tenantId: string, name: string): Promise<boolean>;
  rename(tenantId: string, from: string, to: string): Promise<number>;
  remove(tenantId: string, tag: string): Promise<number>;
}

/** L'issue d'un renommage ou d'une suppression d'étiquette : la route la traduit en statut, l'outil en refus. */
export type IssueEtiquette<T> = { ok: true; valeur: T } | { ok: false; statut: 400; erreur: string };

/*
 * LES CORPS DES ÉTIQUETTES, LUS PAR LEUR SCHÉMA (B10, livraison 8c-1), exportés pour la parité des champs
 * (`tests/parite/champs.ts`), qui les compare à `create_tag` et `rename_tag`. Pas de borne haute : la console coupe une
 * étiquette à 64 caractères (`normaliserEtiquette`) plutôt que de la refuser. Un corps que le schéma refuse ne porte
 * rien : la fonction partagée le refuse avec sa phrase, comme avant.
 */

/** `POST .../tags` : le nom de l'étiquette à déclarer, sans ses blancs. */
export const corpsEtiquetteCreee = z.object({ name: z.string().trim().min(1) });

/** `PATCH .../tags` : l'étiquette actuelle et son nouveau nom, sans leurs blancs. */
export const corpsEtiquetteRenommee = z.object({ from: z.string().trim().min(1), to: z.string().trim().min(1) });

/**
 * Renomme une étiquette sur toutes les fiches (elle rejoint l'étiquette `to` si elle existe déjà). Partagée par
 * `PATCH /tags` et l'outil `rename_tag` (lot 1 du CSM virtuel, B10).
 */
export async function renommerEtiquette(
  deps: Pick<TagsRouteDeps, 'rename'>, tenantId: string, from: unknown, to: unknown,
): Promise<IssueEtiquette<{ renamed: number }>> {
  if (!nonEmpty(from) || !nonEmpty(to)) return { ok: false, statut: 400, erreur: 'from et to requis' };
  const de = from.trim();
  // Bornée comme toute pose (64 caractères) : plus longue, l'étiquette ne pourrait plus être ni renommée ni retirée par
  // les outils, qui annoncent cette borne.
  const vers = normaliserEtiquette(to);
  if (de === vers) return { ok: false, statut: 400, erreur: 'from et to identiques' };
  return { ok: true, valeur: { renamed: await deps.rename(tenantId, de, vers) } };
}

/**
 * Déclare une étiquette sans la poser sur aucune fiche (Contenu > Étiquettes). Partagée par `POST /tags` et l'outil
 * `create_tag` (B10, livraison 7g-1, relecture) : déclarée, elle est CONNUE de l'espace (`etiquettesInconnues`), donc
 * acceptée sur une fiche par l'API publique et dans l'exclusion d'une cible, avant qu'un contact la porte. Bornée comme
 * toute pose (`normaliserEtiquette`) ; `created` est faux si elle était déjà déclarée.
 */
export async function creerEtiquette(
  deps: Pick<TagsRouteDeps, 'create'>, tenantId: string, name: unknown,
): Promise<IssueEtiquette<{ name: string; created: boolean }>> {
  if (!nonEmpty(name)) return { ok: false, statut: 400, erreur: 'name requis' };
  const nom = normaliserEtiquette(name);
  return { ok: true, valeur: { name: nom, created: await deps.create(tenantId, nom) } };
}

/** Retire une étiquette de toutes les fiches. Partagée par `DELETE /tags` et l'outil `delete_tag` (B10). */
export async function supprimerEtiquette(
  deps: Pick<TagsRouteDeps, 'remove'>, tenantId: string, tag: unknown,
): Promise<IssueEtiquette<{ removed: number }>> {
  if (!nonEmpty(tag)) return { ok: false, statut: 400, erreur: 'tag requis' };
  return { ok: true, valeur: { removed: await deps.remove(tenantId, tag.trim()) } };
}

/** Gestion des tags (menu Contenu), admin-only. Modèle mixte : table `tags` (tags déclarés, créés à vide)
 *  + tags portés par les contacts (`contacts.tags`). listDistinct = union des deux (cf. PgTagStore). */
export function registerTags(app: FastifyInstance, deps: TagsRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };

  app.get('/tenants/:tenantId/tags', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send({ tags: await deps.listDistinct(tenant) });
  });

  // Créer (déclarer) un tag réutilisable, même sans contact : la MÊME fonction que l'outil `create_tag`.
  app.post('/tenants/:tenantId/tags', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsEtiquetteCreee.safeParse(objetOuNull(req.body) ?? {});
    const r = await creerEtiquette(deps, tenant, lu.data?.name);
    if (!r.ok) return reply.code(r.statut).send({ error: r.erreur });
    return reply.code(r.valeur.created ? 201 : 200).send(r.valeur);
  });

  app.patch('/tenants/:tenantId/tags', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsEtiquetteRenommee.safeParse(objetOuNull(req.body) ?? {});
    const r = await renommerEtiquette(deps, tenant, lu.data?.from, lu.data?.to);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send({ error: r.erreur });
  });

  app.delete('/tenants/:tenantId/tags', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await supprimerEtiquette(deps, tenant, (req.query as { tag?: string }).tag);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send({ error: r.erreur });
  });
}
