import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Guard } from '../auth/middleware';
import { USER_FIELD_TYPES, isUserFieldType, isSystemFieldKey, isReservedFieldLabel, slugify } from '../crm/fields';
import type { UserFieldDef, UserFieldType } from '../crm/types';
import { champsDeLaFiche } from '../crm/champs-fiche';
import { operateursDuChamp } from '../crm/filtre-fiche';
import { espaceVerifie } from './scope';
import { objetOuNull } from '../webhooks/json';

/** Ce que les routes lisent et écrivent du référentiel des champs. */
export interface ChampsDep {
  list(tenantId: string): Promise<UserFieldDef[]>;
  create(tenantId: string, def: UserFieldDef): Promise<'created' | 'exists'>;
  updateField(tenantId: string, key: string, patch: { label?: string; type?: UserFieldType }): Promise<boolean>;
  deleteField(tenantId: string, key: string): Promise<boolean>;
}

export interface FieldsRouteDeps {
  fields: ChampsDep;
  /** Code client racine : renvoyé au GET pour que le front calcule les codes des champs système
  *  (`fld_<client>_sys_<key>`, déterministes, pas de ligne DB). Vide -> réponse sans tenantCode. */
  tenantCode(tenantId: string): Promise<string>;
  contacts: {
    /** Combien de fiches ont chaque champ rempli. Un relevé vide : le sélecteur se contente de ne rien afficher. */
    fieldUsage(tenantId: string): Promise<{ total: number; parChamp: Record<string, number> }>;
  };
  /** L'espace reçoit-il des visiteurs de son site (son chat est ouvert) ? Absent = non, la console n'en parle nulle part. */
  visiteursDuSite?(tenantId: string): boolean;
  /** L'offre ouvre-t-elle le ciblage par l'analyse (`analyse_avancee`, l'Entreprise) ? Le Business a l'analyse, pas ce ciblage. */
  analyseCiblable(tenantId: string): Promise<boolean>;
}

/** L'issue d'une création de champ : le champ, ou un refus avec son statut et sa phrase. */
export type IssueChamp = { ok: true; champ: UserFieldDef } | { ok: false; statut: 400 | 409; erreur: string };

/*
 * LES CORPS DES CHAMPS, LUS PAR LEUR SCHÉMA (B10, livraison 8c-1), exportés pour la parité des champs
 * (`tests/parite/champs.ts`), qui les compare à `create_field` et `update_field`. Ils acceptent ce que la lecture d'avant
 * acceptait, et chaque refus garde son statut et sa phrase. Pas de borne haute sur le libellé : la console n'en a
 * jamais eu (les outils, eux, l'annoncent à 80 caractères).
 */

/** `POST .../user-fields` : le libellé, sans ses blancs, et le type. */
export const corpsChampCree = z.object({ label: z.string().trim().min(1), type: z.enum(USER_FIELD_TYPES) });

/**
 * `PATCH .../user-fields/:key` : le libellé, le type, ou les deux. Lu champ par champ par `modifierChamp`, qui garde
 * l'ordre des refus : un champ système (403) avant tout, et le doublon d'un champ de base (409) avant le type.
 */
export const corpsChampModifie = z.object({
  label: z.string().trim().min(1).optional(),
  type: z.enum(USER_FIELD_TYPES).optional(),
});

/**
 * 🔴 LA création d'un champ personnalisé, partagée par l'écran Contenu et `POST /v1/fields` (lot 13, domaine 5) : la clé
 * dérivée du libellé (slug), immuable ensuite ; un libellé qui fantômiserait un champ de base est refusé, par sa clé
 * dérivée (« BSUID » -> 'bsuid') comme par le libellé lui-même (« Nom », « Téléphone ») ; 409 si la clé existe déjà.
 */
export async function creerChamp(champs: Pick<ChampsDep, 'create'>, tenantId: string, label: string, type: string): Promise<IssueChamp> {
  const libelle = label.trim();
  if (libelle === '') return { ok: false, statut: 400, erreur: 'label requis' };
  if (!isUserFieldType(type)) return { ok: false, statut: 400, erreur: `type invalide (${USER_FIELD_TYPES.join('|')})` };
  const def: UserFieldDef = { key: slugify(libelle), label: libelle, type };
  if (isReservedFieldLabel(def.label)) return { ok: false, statut: 409, erreur: `« ${def.label} » correspond à un champ de base déjà présent` };
  const res = await champs.create(tenantId, def);
  if (res === 'exists') return { ok: false, statut: 409, erreur: `un champ existe déjà pour cette clé (${def.key})` };
  return { ok: true, champ: def };
}

/** L'issue d'une modification ou d'une suppression de champ : la route la traduit en statut, l'outil en refus. */
export type IssueGestionChamp<T> = { ok: true; valeur: T } | { ok: false; statut: 400 | 403 | 404 | 409; erreur: string };

/**
 * Modifie le libellé ou le type d'un champ perso, la clé restant immuable (la renommer casserait les paramMapping de
 * campagnes et les valeurs `contacts.fields` indexées par clé). Partagée par `PATCH /user-fields/:key` et l'outil
 * `update_field` (lot 1 du CSM virtuel, B10) : les MÊMES gardes des deux côtés.
 */
export async function modifierChamp(
  champs: Pick<ChampsDep, 'list' | 'updateField'>, tenantId: string, key: string, b: { label?: unknown; type?: unknown },
): Promise<IssueGestionChamp<{ key: string; label?: string; type?: UserFieldType }>> {
  if (isSystemFieldKey(key)) return { ok: false, statut: 403, erreur: 'champ système (non modifiable)' };
  // Le corps se lit par son schéma (`corpsChampModifie`), un champ après l'autre, dans l'ordre des refus (B10, 8c-1).
  // ⚠️ Un à un, pour tenir cet ordre : un champ ajouté au corps entre donc ici par `corpsChampModifie.shape`, jamais lu
  // par `b.x`, sinon la parité comparerait à l'outil un schéma qui ne le dit pas (`creerCleApi`, lui, lit la saisie entière).
  const patch: { label?: string; type?: UserFieldType } = {};
  const label = corpsChampModifie.shape.label.safeParse(b.label);
  if (!label.success) return { ok: false, statut: 400, erreur: 'label vide' };
  if (label.data !== undefined) {
    // Même garde qu'à la création : renommer un champ perso en « Nom » fabriquerait le doublon par l'autre
    // porte. La clé, elle, reste immuable, donc le renommage ne peut pas créer de collision de clé.
    if (isReservedFieldLabel(label.data)) return { ok: false, statut: 409, erreur: `« ${label.data} » correspond à un champ de base déjà présent` };
    patch.label = label.data;
  }
  const type = corpsChampModifie.shape.type.safeParse(b.type);
  if (!type.success) return { ok: false, statut: 400, erreur: 'type invalide' };
  if (type.data !== undefined) {
    /**
     * 🔴 Un champ `json` garde son type, et aucun champ ne le devient (spec du 2026-11-11) : des valeurs de 1 000
     * caractères relues comme du JSON, ou des JSON de 16 Ko dans un champ texte, casseraient les deux lecteurs.
     */
    const actuel = (await champs.list(tenantId)).find((f) => f.key === key);
    if (actuel && actuel.type !== type.data && (actuel.type === 'json' || type.data === 'json')) {
      return { ok: false, statut: 409, erreur: 'le type JSON se choisit à la création et ne se change plus, dans aucun sens' };
    }
    patch.type = type.data;
  }
  if (patch.label === undefined && patch.type === undefined) return { ok: false, statut: 400, erreur: 'rien à mettre à jour (label ou type)' };
  const ok = await champs.updateField(tenantId, key, patch);
  if (!ok) return { ok: false, statut: 404, erreur: 'champ inconnu' };
  return { ok: true, valeur: { key, ...patch } };
}

/**
 * Supprime la DÉFINITION d'un champ perso (les valeurs restent dans les fiches, invisibles). Partagée par
 * `DELETE /user-fields/:key` et l'outil `delete_field` (B10).
 */
export async function supprimerChamp(champs: Pick<ChampsDep, 'deleteField'>, tenantId: string, key: string): Promise<IssueGestionChamp<{ key: string; deleted: true }>> {
  if (isSystemFieldKey(key)) return { ok: false, statut: 403, erreur: 'champ système (non supprimable)' };
  const ok = await champs.deleteField(tenantId, key);
  if (!ok) return { ok: false, statut: 404, erreur: 'champ inconnu' };
  return { ok: true, valeur: { key, deleted: true } };
}

/**
 * Gestion des user fields (menu Contenu), admin. On édite libellé et type ; la clé est immuable (`modifierChamp`).
 */
export function registerFields(app: FastifyInstance, deps: FieldsRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };

  /**
   * Combien de fiches ont chaque champ rempli, pour le sélecteur de destinataire du bloc « Envoi de mail » (un champ
   * vide partout n'enverrait aucun mail). Déclarée avant `/user-fields/:key` : « usage » n'est pas une clé.
   */
  app.get('/tenants/:tenantId/user-fields/usage', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send(await deps.contacts.fieldUsage(tenant));
  });

  /**
   * LA LISTE UNIQUE DES CHAMPS DE LA FICHE (`src/crm/champs-fiche.ts`), avec les opérateurs de filtre de chacun
   * (vides pour un champ qui ne se filtre pas ainsi). Route à part, délibérément : `/user-fields` alimente dix
   * écrans, dont les variables de message, qui ne doivent pas recevoir l'analyse (décisions 9 et 10 de la spec). La
   * carte des colonnes n'en sort jamais. `visiteurs` : le chat du site est ouvert ici, donc « est un visiteur du site » et
   * « Identifiant du visiteur » ont un sens ; la console ne les montre qu'à cette condition.
   */
  app.get('/tenants/:tenantId/champs-fiche', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const [persos, ciblable] = await Promise.all([deps.fields.list(tenant), deps.analyseCiblable(tenant)]);
    const champs = champsDeLaFiche(persos).map((c) => ({
      cle: c.cle, libelle: c.libelle, provenance: c.provenance, type: c.type,
      // Fermé par l'offre, un champ d'analyse reste décrit et ne se filtre plus : la console ne le propose alors nulle part.
      operateurs: c.provenance === 'analyse' && !ciblable ? [] : operateursDuChamp(c),
    }));
    return reply.code(200).send({ champs, ...(deps.visiteursDuSite?.(tenant) ? { visiteurs: true } : {}) });
  });

  app.get('/tenants/:tenantId/user-fields', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const fields = await deps.fields.list(tenant);
    const tenantCode = await deps.tenantCode(tenant);
    return reply.code(200).send({ fields, ...(tenantCode ? { tenantCode } : {}) });
  });

  // Créer un champ perso : la clé est dérivée du libellé (slug). 409 si la clé existe déjà.
  app.post('/tenants/:tenantId/user-fields', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsChampCree.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) {
      // Le libellé d'abord, puis le type, comme avant.
      const libelle = lu.error.issues.some((i) => i.path[0] === 'label');
      return reply.code(400).send({ error: libelle ? 'label requis' : `type invalide (${USER_FIELD_TYPES.join('|')})` });
    }
    const r = await creerChamp(deps.fields, tenant, lu.data.label, lu.data.type);
    if (!r.ok) return reply.code(r.statut).send({ error: r.erreur });
    return reply.code(201).send(r.champ);
  });

  app.patch('/tenants/:tenantId/user-fields/:key', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { key } = req.params as { key: string };
    const r = await modifierChamp(deps.fields, tenant, key, objetOuNull(req.body) ?? {});
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send({ error: r.erreur });
  });

  app.delete('/tenants/:tenantId/user-fields/:key', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { key } = req.params as { key: string };
    const r = await supprimerChamp(deps.fields, tenant, key);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send({ error: r.erreur });
  });
}
