import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { AnnotationsMcp, OutilMcp } from './outils';
import { RefusOutil } from './saisie';
import { ecriture, personneRequise } from './outils-agent';
import { estUuid } from '../http/scope';
import { LISTES } from './ecran';
import type { Groupe, RegleGroupe } from '../inbox/groupes.pg';
import type { GroupesDep } from '../http/groupes';

/**
 * LES GROUPES DE L'INBOX DEPUIS CLAUDE (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, lot 2) : les
 * mêmes gestes que la carte Groupes de Compte & équipe, par le MÊME magasin et le MÊME journal (`deps.compte.equipe`).
 * Fonction d'offre `groupes` (Business et Entreprise) : en Pro, l'outil reste listé et refuse avec le lien de l'offre.
 *
 * Direct, au nom de la personne, comme renommer ou rétrograder un membre : composer un groupe ne fait entrer personne
 * dans l'espace. Un jeton OAuth n'est valable que pour un administrateur effectif, et les routes sont aux admins.
 */
export type GroupesMcpDep = Pick<GroupesDep, 'lister' | 'creer' | 'modifier' | 'supprimer' | 'poserMembre' | 'retirerMembre'
  | 'reglesDeReaffectation' | 'poserReglesDeReaffectation'>;

const lecture = (title: string): AnnotationsMcp => ({ title, readOnlyHint: true, openWorldHint: false });

const GROUPE_ID = { type: 'string' as const, format: 'uuid', minLength: 1, maxLength: 100, description: 'The group id (list_groups).' };
const NOM = { type: 'string' as const, minLength: 1, maxLength: 60, description: 'The group name, unique in the workspace (case and spaces aside).' };
/** Les noms de la règle côté outil, en anglais comme le reste des outils ; la base garde les siens. */
const REGLES_OUTIL = ['none', 'random', 'round_robin'] as const;
const REGLE = {
  type: 'string' as const, enum: [...REGLES_OUTIL],
  description: 'none: the conversation stays with the group, a manager hands it to an agent; random: it goes at once to an '
    + 'agent of the group drawn at random by weight; round_robin: it goes at once to the agent who has waited longest.',
};
const VERS_BASE: Readonly<Record<string, RegleGroupe>> = { none: 'aucune', random: 'hasard', round_robin: 'tour_de_role' };
const VERS_OUTIL: Readonly<Record<RegleGroupe, string>> = { aucune: 'none', hasard: 'random', tour_de_role: 'round_robin' };

function vue(g: Groupe): Record<string, unknown> {
  return {
    id: g.id, name: g.nom, rule: VERS_OUTIL[g.regle], conversations_at_group_level: g.conversations,
    members: g.membres.map((m) => ({ member_id: m.userId, name: m.nom, role: m.role, weight: m.poids, disabled: m.desactive })),
  };
}

function groupe(args: Record<string, unknown>): string {
  const v = args.group_id;
  if (typeof v !== 'string' || !estUuid(v)) throw new RefusOutil('paramètre « group_id » : un identifiant est attendu (list_groups)', 'invalid_args');
  return v.toLowerCase();
}

function nom(args: Record<string, unknown>, requis: boolean): string | undefined {
  const v = args.name;
  if (v === undefined && !requis) return undefined;
  if (typeof v !== 'string' || v.trim() === '' || v.trim().length > 60) {
    throw new RefusOutil('paramètre « name » : un texte de 1 à 60 caractères', 'invalid_args');
  }
  return v.trim();
}

function regle(args: Record<string, unknown>): RegleGroupe | undefined {
  const v = args.rule;
  if (v === undefined) return undefined;
  const r = typeof v === 'string' ? VERS_BASE[v] : undefined;
  if (!r) throw new RefusOutil('paramètre « rule » : none, random ou round_robin', 'invalid_args');
  return r;
}

/** La liste complète des membres voulue, sans doublon, chacun avec son poids (100 par défaut). */
function membres(args: Record<string, unknown>): Array<{ userId: string; poids: number }> | undefined {
  const v = args.members;
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > 200) throw new RefusOutil('paramètre « members » : une liste (200 au plus)', 'invalid_args');
  const vus = new Set<string>();
  return v.map((m) => {
    const o = (m ?? {}) as Record<string, unknown>;
    if (typeof o.member_id !== 'string' || !estUuid(o.member_id)) throw new RefusOutil('« members[].member_id » : un identifiant de membre (list_members)', 'invalid_args');
    const id = o.member_id.toLowerCase();
    if (vus.has(id)) throw new RefusOutil(`« members » : le membre ${id} apparaît deux fois`, 'invalid_args');
    vus.add(id);
    const poids = o.weight ?? 100;
    if (typeof poids !== 'number' || !Number.isInteger(poids) || poids < 0 || poids > 100) {
      throw new RefusOutil('« members[].weight » : un entier de 0 à 100', 'invalid_args');
    }
    return { userId: id, poids };
  });
}

const NOM_PRIS = new RefusOutil('un autre groupe de l’espace porte déjà ce nom', 'conflict');
const INCONNU = new RefusOutil('groupe inconnu dans cet espace (list_groups)', 'not_found');

export const OUTILS_GROUPES: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_groups'),
    fonction: 'groupes',
    description:
      'Lists the groups of the workspace, as the Groups card of the console Account & team page shows them: each group '
      + 'receives the conversations a scenario or a member sends it and shares them out by its rule (none, random, '
      + 'round_robin); only its agents receive them automatically, its managers and admins supervise it. Each group comes '
      + 'with its members (role, weight for the random draw) and the number of conversations left at group level.',
    annotations: lecture('List the groups'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId, _args, personne) {
      personneRequise(personne);
      return { groups: (await deps.compte.equipe.groupes.lister(tenantId)).map(vue) };
    },
  },
  {
    ...ficheOutilMcp('create_group'),
    fonction: 'groupes',
    description:
      'Creates a group of the workspace, as the console Account & team page does, with its rule (none by default). Add '
      + 'its members with update_group. Returns the group.',
    annotations: ecriture('Create a group', false, false),
    entree: { type: 'object', properties: { name: NOM, rule: REGLE }, required: ['name'], additionalProperties: false },
    ecran: () => LISTES.equipe,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const n = nom(args, true)!;
      const r = regle(args);
      const g = deps.compte.equipe.groupes;
      const cree = await g.creer(tenantId, n);
      if (cree === 'nom_pris') throw NOM_PRIS;
      const final = r && r !== 'aucune' ? await g.modifier(tenantId, cree.id, { regle: r }) : cree;
      if (final === null || final === 'nom_pris') throw INCONNU;
      await deps.compte.equipe.audit(tenantId, { userId: p.userId, email: null }, 'groupe.cree', { kind: 'groupe', id: cree.id }, {});
      return vue(final);
    },
  },
  {
    ...ficheOutilMcp('update_group'),
    fonction: 'groupes',
    description:
      'Renames a group, changes its rule, or sets its members, as the console Account & team page does. Only the fields '
      + 'provided change. members is the COMPLETE list wanted: members left out leave the group (their conversations stay '
      + 'theirs), the others are added or keep their place with the weight given (100 by default; it only counts for an '
      + 'agent, with the random rule; 0 receives nothing). Member ids come from list_members. Returns the group.',
    annotations: ecriture('Update a group', true, false),
    entree: {
      type: 'object',
      properties: {
        group_id: GROUPE_ID,
        name: NOM,
        rule: REGLE,
        members: {
          type: 'array', maxItems: 200,
          items: {
            type: 'object',
            properties: {
              member_id: { type: 'string', format: 'uuid', minLength: 1, maxLength: 100, description: 'The member id (list_members).' },
              weight: { type: 'integer', minimum: 0, maximum: 100, description: 'Weight for the random draw, 100 by default.' },
            },
            required: ['member_id'],
            additionalProperties: false,
          },
          description: 'The complete list of members wanted.',
        },
      },
      required: ['group_id'],
      additionalProperties: false,
    },
    ecran: () => LISTES.equipe,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = groupe(args);
      const n = nom(args, false);
      const r = regle(args);
      const voulus = membres(args);
      if (n === undefined && r === undefined && voulus === undefined) throw new RefusOutil('rien à changer : name, rule ou members', 'invalid_args');
      const g = deps.compte.equipe.groupes;
      // 🔴 TOUT SE VÉRIFIE AVANT LA PREMIÈRE ÉCRITURE (relecture du lot 2) : un membre d'un autre espace découvert au milieu
      // laissait le nom changé et des membres retirés, sous un refus qui ne le disait pas. Le groupe et chaque membre voulu
      // sont lus d'abord ; un refus après ce point (un nom pris) ne trouve encore rien d'écrit.
      const actuel = (await g.lister(tenantId)).find((x) => x.id === id);
      if (!actuel) throw INCONNU;
      if (voulus !== undefined) {
        const espace = new Set((await deps.compte.equipe.users.list(tenantId)).map((u) => u.id.toLowerCase()));
        const etranger = voulus.find((v) => !espace.has(v.userId));
        if (etranger) throw new RefusOutil(`le membre ${etranger.userId} n’est pas de cet espace (list_members) : rien n’a changé`, 'not_found');
      }
      const journal = (action: 'groupe.modifie' | 'groupe.membre_pose' | 'groupe.membre_retire', detail: Record<string, unknown>) =>
        deps.compte.equipe.audit(tenantId, { userId: p.userId, email: null }, action, { kind: 'groupe', id }, detail);
      if (n !== undefined || r !== undefined) {
        const m = await g.modifier(tenantId, id, { ...(n !== undefined ? { nom: n } : {}), ...(r !== undefined ? { regle: r } : {}) });
        if (m === null) throw INCONNU;
        if (m === 'nom_pris') throw NOM_PRIS;
        await journal('groupe.modifie', { champs: [...(n !== undefined ? ['nom'] : []), ...(r !== undefined ? ['regle'] : [])], ...(r !== undefined ? { regle: r } : {}) });
      }
      if (voulus !== undefined) {
        const garder = new Set(voulus.map((v) => v.userId));
        for (const m of actuel.membres) {
          if (!garder.has(m.userId) && await g.retirerMembre(tenantId, id, m.userId)) await journal('groupe.membre_retire', { membre: m.userId });
        }
        for (const v of voulus) {
          // Vérifié plus haut : un `false` ici dit un membre retiré de l'espace entre-temps, rare et sans fuite.
          if (!(await g.poserMembre(tenantId, id, v.userId, v.poids))) throw new RefusOutil(`le membre ${v.userId} vient de quitter l’espace (list_members)`, 'not_found');
          await journal('groupe.membre_pose', { membre: v.userId, poids: v.poids });
        }
      }
      const final = (await g.lister(tenantId)).find((x) => x.id === id);
      if (!final) throw INCONNU;
      return vue(final);
    },
  },
  {
    ...ficheOutilMcp('delete_group'),
    fonction: 'groupes',
    description:
      'Deletes a group, as the console Account & team page does: the conversations left at group level go back to '
      + 'unassigned, its members keep the conversations assigned to them. Returns how many conversations went back.',
    annotations: ecriture('Delete a group', true, false),
    entree: { type: 'object', properties: { group_id: GROUPE_ID }, required: ['group_id'], additionalProperties: false },
    ecran: () => LISTES.equipe,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = groupe(args);
      const r = await deps.compte.equipe.groupes.supprimer(tenantId, id);
      if (r === null) throw INCONNU;
      await deps.compte.equipe.audit(tenantId, { userId: p.userId, email: null }, 'groupe.supprime', { kind: 'groupe', id }, { conversations_rendues: r.rendues });
      return { group_id: id, conversations_returned_to_unassigned: r.rendues };
    },
  },
];
