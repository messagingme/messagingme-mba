import { request } from '../http';

/**
 * LES GROUPES DE L'INBOX, côté console (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, lot 2) : la carte
 * Groupes de Compte & équipe. Admins seulement, Business et Entreprise ; les règles et le refus viennent du serveur
 * (`src/http/groupes.ts`).
 */

export type RegleGroupe = 'aucune' | 'hasard' | 'tour_de_role';
export const REGLES_GROUPE: readonly RegleGroupe[] = ['aucune', 'hasard', 'tour_de_role'];
/** Les bornes du serveur (CHECK de la migration 0334). */
export const NOM_GROUPE_MAX = 60;
export const POIDS_MAX = 100;

export interface MembreDeGroupe {
  userId: string;
  nom: string;
  role: string;
  poids: number;
  desactive: boolean;
}

export interface Groupe {
  id: string;
  nom: string;
  regle: RegleGroupe;
  /** Les conversations laissées au niveau du groupe : elles reviennent au pot commun s'il est supprimé. */
  conversations: number;
  membres: MembreDeGroupe[];
}

const estRegle = (v: unknown): v is RegleGroupe => typeof v === 'string' && (REGLES_GROUPE as readonly string[]).includes(v);

/** Un groupe lu du réseau, vérifié champ par champ (la carte fait `.map` dessus pendant le rendu), ou `null`. */
export function lireGroupe(v: unknown): Groupe | null {
  if (v === null || typeof v !== 'object') return null;
  const g = v as Record<string, unknown>;
  if (typeof g.id !== 'string' || typeof g.nom !== 'string' || !estRegle(g.regle)) return null;
  const membres = Array.isArray(g.membres)
    ? g.membres.flatMap((m): MembreDeGroupe[] => {
      if (m === null || typeof m !== 'object') return [];
      const x = m as Record<string, unknown>;
      if (typeof x.userId !== 'string' || typeof x.nom !== 'string' || typeof x.role !== 'string' || typeof x.poids !== 'number') return [];
      return [{ userId: x.userId, nom: x.nom, role: x.role, poids: x.poids, desactive: x.desactive === true }];
    })
    : [];
  return { id: g.id, nom: g.nom, regle: g.regle, conversations: typeof g.conversations === 'number' ? g.conversations : 0, membres };
}

export async function listGroupes(tenantId: string): Promise<Groupe[]> {
  const r = await request<{ groupes?: unknown }>(`/tenants/${tenantId}/groupes`);
  return Array.isArray(r?.groupes) ? r.groupes.flatMap((g) => { const l = lireGroupe(g); return l ? [l] : []; }) : [];
}

export async function creerGroupe(tenantId: string, nom: string): Promise<Groupe | null> {
  const r = await request<{ groupe?: unknown }>(`/tenants/${tenantId}/groupes`, { method: 'POST', body: JSON.stringify({ nom }) });
  return lireGroupe(r?.groupe);
}

export async function modifierGroupe(tenantId: string, groupeId: string, patch: { nom?: string; regle?: RegleGroupe }): Promise<Groupe | null> {
  const r = await request<{ groupe?: unknown }>(`/tenants/${tenantId}/groupes/${groupeId}`, { method: 'PATCH', body: JSON.stringify(patch) });
  return lireGroupe(r?.groupe);
}

export function supprimerGroupe(tenantId: string, groupeId: string): Promise<{ groupeId: string; conversationsRendues: number }> {
  return request(`/tenants/${tenantId}/groupes/${groupeId}`, { method: 'DELETE' });
}

/** Met un membre dans le groupe, ou change son poids (`poids` absent : 100 à l'entrée, inchangé ensuite). */
export function poserMembreGroupe(tenantId: string, groupeId: string, userId: string, poids?: number): Promise<{ groupeId: string; userId: string }> {
  return request(`/tenants/${tenantId}/groupes/${groupeId}/membres/${userId}`, {
    method: 'PUT', body: JSON.stringify(poids === undefined ? {} : { poids }),
  });
}

export function retirerMembreGroupe(tenantId: string, groupeId: string, userId: string): Promise<{ groupeId: string; userId: string }> {
  return request(`/tenants/${tenantId}/groupes/${groupeId}/membres/${userId}`, { method: 'DELETE' });
}

/** Les deux règles de réaffectation (lot 3, Paramètres > Général) : admins seulement, Business et Entreprise. */
/** Ce que voit un agent (lot 4) : les siennes, + celles de ses groupes, + celles de ses collègues de groupe, ou tout. */
export type VisibiliteAgents = 'siennes' | 'groupes' | 'collegues' | 'entreprise';
/** Ce que voit un manager : celles de ses groupes, affectées ou non, ou toute l’entreprise. */
export type VisibiliteManagers = 'groupes' | 'entreprise';
export const VISIBILITES_AGENTS: readonly VisibiliteAgents[] = ['siennes', 'groupes', 'collegues', 'entreprise'];
export const VISIBILITES_MANAGERS: readonly VisibiliteManagers[] = ['groupes', 'entreprise'];

/** Les six règles de l’espace (`src/inbox/assignment.ts`, `ReglesAffectation`), réglées par un admin dans Paramètres > Général. */
export interface ReglesAffectation {
  agentsPeuventReaffecter: boolean;
  managersHorsGroupes: boolean;
  /**
   * Les quatre réglages de visibilité, ABSENTS d’une API d’avant le lot 4 (la console part au push, l’API à son
   * déploiement) : l’écran n’en montre alors pas les choix, plutôt qu’un réglage que le serveur refuserait.
   */
  visibiliteAgents?: VisibiliteAgents;
  visibiliteAgentsNonAffectees?: boolean;
  visibiliteManagers?: VisibiliteManagers;
  visibiliteManagersNonAffectees?: boolean;
}

function lireRegles(v: unknown): ReglesAffectation {
  const o = (v ?? {}) as Record<string, unknown>;
  // Les défauts du serveur pour une réponse illisible : le comportement d’avant les groupes.
  const regles: ReglesAffectation = { agentsPeuventReaffecter: o.agentsPeuventReaffecter === true, managersHorsGroupes: o.managersHorsGroupes !== false };
  const agents = VISIBILITES_AGENTS.find((x) => x === o.visibiliteAgents);
  const managers = VISIBILITES_MANAGERS.find((x) => x === o.visibiliteManagers);
  // Les quatre ensemble ou aucun : une moitié de visibilité ne se règle pas.
  if (agents === undefined || managers === undefined) return regles;
  return {
    ...regles,
    visibiliteAgents: agents, visibiliteAgentsNonAffectees: o.visibiliteAgentsNonAffectees !== false,
    visibiliteManagers: managers, visibiliteManagersNonAffectees: o.visibiliteManagersNonAffectees !== false,
  };
}

export async function lireReglesAffectation(tenantId: string): Promise<ReglesAffectation> {
  return lireRegles(await request<unknown>(`/tenants/${tenantId}/regles-affectation`));
}

export async function poserReglesAffectation(tenantId: string, patch: Partial<ReglesAffectation>): Promise<ReglesAffectation> {
  return lireRegles(await request<unknown>(`/tenants/${tenantId}/regles-affectation`, { method: 'PATCH', body: JSON.stringify(patch) }));
}
