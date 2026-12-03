import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Guard } from '../auth/middleware';
import { makeJournal, type AuditSink } from '../audit/journal';
import { objetOuNull } from '../webhooks/json';
import { espaceVerifie, estUuid } from './scope';
import { NOM_GROUPE_MAX, POIDS_MAX, REGLES_GROUPE, type Groupe, type NomPris, type RegleGroupe } from '../inbox/groupes.pg';
import { VISIBILITES_AGENTS, VISIBILITES_MANAGERS, type ReglesAffectation, type VisibiliteAgents, type VisibiliteManagers } from '../inbox/assignment';

/**
 * LES GROUPES DE L'INBOX, PAGE COMPTE & ÉQUIPE (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, lot 2).
 *
 * 🔴 RÉSERVÉ AUX ADMINS, lecture comprise : seuls les admins créent, suppriment et composent les groupes (demande de
 * Julien, 2026-12-02), et l'écran qui les lit est celui des admins. Ce que les autres rôles voient d'un groupe (son nom
 * dans l'Inbox) leur arrive par les routes de l'Inbox. La fonction d'offre `groupes` (Business et Entreprise) est posée
 * au montage (`src/server.ts`), pas ici.
 *
 * Chaque écriture passe au journal d'audit, signée de son auteur ; le détail ne porte jamais le nom du groupe.
 *
 * Les DEUX RÈGLES DE RÉAFFECTATION (lot 3, Paramètres > Général) vivent ici aussi : elles n'ont de sens qu'avec les
 * groupes, et partagent leur garde (admins) et leur offre (Business et Entreprise).
 */

/** Ce que les routes lisent et écrivent des groupes : le magasin `PgGroupesStore`, passé entier (ses méthodes lisent `this`). */
export interface GroupesDep {
  lister(tenantId: string): Promise<Groupe[]>;
  creer(tenantId: string, nom: string): Promise<Groupe | NomPris>;
  modifier(tenantId: string, groupeId: string, patch: { nom?: string; regle?: RegleGroupe }): Promise<Groupe | NomPris | null>;
  supprimer(tenantId: string, groupeId: string): Promise<{ rendues: number } | null>;
  poserMembre(tenantId: string, groupeId: string, userId: string, poids?: number): Promise<boolean>;
  retirerMembre(tenantId: string, groupeId: string, userId: string): Promise<boolean>;
  reglesAffectation(tenantId: string): Promise<ReglesAffectation>;
  poserReglesAffectation(tenantId: string, patch: Partial<ReglesAffectation>): Promise<ReglesAffectation>;
}

export interface GroupesRouteDeps {
  groupes: GroupesDep;
  audit: AuditSink;
}

/** Un nom de groupe : visible, ramené à ses bords, au plus 60 caractères (le CHECK de 0334). */
const nomGroupe = z.string().trim().min(1).max(NOM_GROUPE_MAX);

/** `POST .../groupes` : un nom, rien d'autre. */
export const corpsCreationGroupe = z.object({ nom: nomGroupe }).strict();

/** `PATCH .../groupes/:groupeId` : le nom, la règle, ou les deux ; au moins l'un. */
export const corpsModificationGroupe = z.object({
  nom: nomGroupe.optional(),
  regle: z.enum(REGLES_GROUPE as [RegleGroupe, ...RegleGroupe[]]).optional(),
}).strict().refine((c) => c.nom !== undefined || c.regle !== undefined, { message: 'nom ou regle requis' });

/** `PUT .../groupes/:groupeId/membres/:userId` : le poids du tirage au hasard (0 à 100), facultatif. */
export const corpsMembreGroupe = z.object({ poids: z.number().int().min(0).max(POIDS_MAX).optional() }).strict();

/**
 * `PATCH .../regles-affectation` : une ou plusieurs des six règles de l'espace (lots 3 et 4) ; au moins l'une. Qui
 * réaffecte, et ce que voient les agents et les managers (`src/inbox/assignment.ts`).
 */
export const corpsReglesAffectation = z.object({
  agentsPeuventReaffecter: z.boolean().optional(),
  managersHorsGroupes: z.boolean().optional(),
  visibiliteAgents: z.enum(VISIBILITES_AGENTS as [VisibiliteAgents, ...VisibiliteAgents[]]).optional(),
  visibiliteAgentsNonAffectees: z.boolean().optional(),
  visibiliteManagers: z.enum(VISIBILITES_MANAGERS as [VisibiliteManagers, ...VisibiliteManagers[]]).optional(),
  visibiliteManagersNonAffectees: z.boolean().optional(),
}).strict().refine((c) => Object.values(c).some((v) => v !== undefined), { message: 'une règle requise' });

/** Les six règles, dans l'ordre : une écriture n'entre au journal que si l'une d'elles a changé. */
const CLES_DES_REGLES = ['agentsPeuventReaffecter', 'managersHorsGroupes', 'visibiliteAgents', 'visibiliteAgentsNonAffectees',
  'visibiliteManagers', 'visibiliteManagersNonAffectees'] as const satisfies ReadonlyArray<keyof ReglesAffectation>;

const NOM_PRIS = 'Un autre groupe de l’espace porte déjà ce nom.';
const INCONNU = 'Groupe inconnu.';

export function registerGroupes(app: FastifyInstance, deps: GroupesRouteDeps, gardeAdmin: Guard): void {
  const journal = makeJournal(deps.audit);
  const opts = { preHandler: gardeAdmin };

  app.get('/tenants/:tenantId/regles-affectation', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send(await deps.groupes.reglesAffectation(tenant));
  });

  /** Une règle changée passe au journal avec son état avant et après ; une écriture qui ne change rien n'y laisse rien. */
  app.patch('/tenants/:tenantId/regles-affectation', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsReglesAffectation.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) {
      return reply.code(400).send({
        error: `Une règle au moins : agentsPeuventReaffecter, managersHorsGroupes, visibiliteAgentsNonAffectees, visibiliteManagersNonAffectees (booléens), visibiliteAgents (${VISIBILITES_AGENTS.join(', ')}) ou visibiliteManagers (${VISIBILITES_MANAGERS.join(', ')}).`,
      });
    }
    const avant = await deps.groupes.reglesAffectation(tenant);
    const apres = await deps.groupes.poserReglesAffectation(tenant, lu.data);
    if (CLES_DES_REGLES.some((k) => avant[k] !== apres[k])) {
      await journal(tenant, req, 'settings.regles_affectation', { kind: 'tenant', id: tenant }, { avant, apres });
    }
    return reply.code(200).send(apres);
  });

  app.get('/tenants/:tenantId/groupes', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send({ groupes: await deps.groupes.lister(tenant) });
  });

  app.post('/tenants/:tenantId/groupes', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const lu = corpsCreationGroupe.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) return reply.code(400).send({ error: `Un nom de groupe est attendu (1 à ${NOM_GROUPE_MAX} caractères).` });
    const groupe = await deps.groupes.creer(tenant, lu.data.nom);
    if (groupe === 'nom_pris') return reply.code(409).send({ error: NOM_PRIS, code: 'nom_pris' });
    await journal(tenant, req, 'groupe.cree', { kind: 'groupe', id: groupe.id });
    return reply.code(201).send({ groupe });
  });

  app.patch('/tenants/:tenantId/groupes/:groupeId', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { groupeId } = req.params as { groupeId: string };
    if (!estUuid(groupeId)) return reply.code(404).send({ error: INCONNU });
    const lu = corpsModificationGroupe.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) {
      return reply.code(400).send({ error: `Un nom (1 à ${NOM_GROUPE_MAX} caractères) ou une règle (${REGLES_GROUPE.join(', ')}) est attendu.` });
    }
    const groupe = await deps.groupes.modifier(tenant, groupeId, lu.data);
    if (groupe === null) return reply.code(404).send({ error: INCONNU });
    if (groupe === 'nom_pris') return reply.code(409).send({ error: NOM_PRIS, code: 'nom_pris' });
    await journal(tenant, req, 'groupe.modifie', { kind: 'groupe', id: groupeId }, {
      champs: Object.keys(lu.data), ...(lu.data.regle !== undefined ? { regle: lu.data.regle } : {}),
    });
    return reply.code(200).send({ groupe });
  });

  app.delete('/tenants/:tenantId/groupes/:groupeId', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { groupeId } = req.params as { groupeId: string };
    if (!estUuid(groupeId)) return reply.code(404).send({ error: INCONNU });
    const r = await deps.groupes.supprimer(tenant, groupeId);
    if (r === null) return reply.code(404).send({ error: INCONNU });
    await journal(tenant, req, 'groupe.supprime', { kind: 'groupe', id: groupeId }, { conversations_rendues: r.rendues });
    return reply.code(200).send({ groupeId, conversationsRendues: r.rendues });
  });

  app.put('/tenants/:tenantId/groupes/:groupeId/membres/:userId', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { groupeId, userId } = req.params as { groupeId: string; userId: string };
    if (!estUuid(groupeId) || !estUuid(userId)) return reply.code(404).send({ error: 'Groupe ou membre inconnu.' });
    const lu = corpsMembreGroupe.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) return reply.code(400).send({ error: `Le poids est un entier de 0 à ${POIDS_MAX}.` });
    if (!(await deps.groupes.poserMembre(tenant, groupeId, userId, lu.data.poids))) {
      return reply.code(404).send({ error: 'Groupe ou membre inconnu.' });
    }
    await journal(tenant, req, 'groupe.membre_pose', { kind: 'groupe', id: groupeId }, {
      membre: userId, ...(lu.data.poids !== undefined ? { poids: lu.data.poids } : {}),
    });
    return reply.code(200).send({ groupeId, userId });
  });

  app.delete('/tenants/:tenantId/groupes/:groupeId/membres/:userId', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { groupeId, userId } = req.params as { groupeId: string; userId: string };
    if (!estUuid(groupeId) || !estUuid(userId)) return reply.code(404).send({ error: 'Groupe ou membre inconnu.' });
    if (!(await deps.groupes.retirerMembre(tenant, groupeId, userId))) {
      return reply.code(404).send({ error: 'Ce membre n’est pas dans ce groupe.' });
    }
    await journal(tenant, req, 'groupe.membre_retire', { kind: 'groupe', id: groupeId }, { membre: userId });
    return reply.code(200).send({ groupeId, userId });
  });
}
