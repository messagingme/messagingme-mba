'use client';

import { request } from './http';

/**
 * TOOLS > INTÉGRATIONS > CALENDLY (tâche 8 du plan `2026-12-04-integration-calendly.md` ; les routes :
 * `src/http/integration-calendly.ts`) : les comptes Calendly branchés sur l'espace, brancher un jeton personnel, relire
 * l'historique d'un compte, le débrancher. Chaque geste rend la liste à jour.
 *
 * ⚠️ Importé EN DIRECT (`@/lib/api-calendly`), jamais ajouté au barrel `lib/api.ts`, comme `api-klaviyo`.
 * ⚠️ UNE RÉPONSE INATTENDUE (un proxy qui rend `{}`, une API plus ancienne que l'écran) se lit « aucun compte », jamais
 * comme une panne du rendu ; une lecture qui ÉCHOUE remonte son erreur.
 * 🔴 Le jeton ne revient jamais : le serveur ne le rend pas.
 */

const base = (tenantId: string): string => `/tenants/${tenantId}/integrations/calendly`;

export type PorteeCalendly = 'organization' | 'user';
export type EtatAbonnementCalendly = 'aucun' | 'actif' | 'desactive';

export interface CompteCalendlyVue {
  compteId: string;
  /** Le nom de l'organisation, ou celui du conseiller pour un compte personnel. */
  nom: string;
  /** `organization` : le jeton d'un administrateur, qui couvre tous les conseillers ; `user` : un seul conseiller. */
  portee: PorteeCalendly;
  abonnementEtat: EtatAbonnementCalendly;
  /** Calendly refuse le jeton (révoqué, ou sans les droits) : un neuf est attendu. */
  jetonRefuse: boolean;
  brancheLe: string | null;
  derniereReceptionLe: string | null;
  /** Les RDV rangés dans CET espace depuis sept jours. */
  rdvSeptJours: number;
  /** Les réservations de ce compte qui n'ont pu se rattacher à aucun contact, tous espaces confondus (API d'après 0344). */
  ignores: number;
  dernierIgnoreLe: string | null;
}

export interface IntegrationCalendlyVue {
  /** L'instance sait-elle brancher un compte (chiffrement et adresse publique de l'API) ? */
  disponible: boolean;
  comptes: CompteCalendlyVue[];
}

const objet = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const nombre = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

function compteDe(v: unknown): CompteCalendlyVue | null {
  const c = objet(v);
  const compteId = texte(c.compteId);
  if (compteId === null) return null;
  return {
    compteId,
    nom: texte(c.nom) ?? 'Calendly',
    portee: c.portee === 'organization' ? 'organization' : 'user',
    abonnementEtat: c.abonnementEtat === 'actif' || c.abonnementEtat === 'desactive' ? c.abonnementEtat : 'aucun',
    jetonRefuse: c.jetonRefuse === true,
    brancheLe: texte(c.brancheLe),
    derniereReceptionLe: texte(c.derniereReceptionLe),
    rdvSeptJours: nombre(c.rdvSeptJours),
    ignores: nombre(c.ignores),
    dernierIgnoreLe: texte(c.dernierIgnoreLe),
  };
}

/** La vue lue de la réponse, champ par champ : ce qui manque ou ne convient pas prend sa valeur « aucun compte ». */
export function integrationCalendlyDe(v: unknown): IntegrationCalendlyVue {
  const r = objet(v);
  return {
    disponible: r.disponible === true,
    comptes: Array.isArray(r.comptes) ? r.comptes.map(compteDe).filter((c): c is CompteCalendlyVue => c !== null) : [],
  };
}

export async function lireCalendly(tenantId: string): Promise<IntegrationCalendlyVue> {
  return integrationCalendlyDe(await request<unknown>(base(tenantId)));
}

/** Brancher un compte par son jeton personnel : Calendly l'essaie, puis l'abonnement aux réservations se crée. */
export async function brancherCalendly(tenantId: string, jeton: string): Promise<IntegrationCalendlyVue> {
  return integrationCalendlyDe(await request<unknown>(base(tenantId), { method: 'POST', body: JSON.stringify({ jeton }) }));
}

/** Relire les rendez-vous d'un compte depuis une date (`AAAA-MM-JJ`) : le rattrapage tourne en arrière-plan. */
export async function relireHistoriqueCalendly(tenantId: string, compteId: string, depuis: string): Promise<IntegrationCalendlyVue> {
  return integrationCalendlyDe(await request<unknown>(`${base(tenantId)}/${encodeURIComponent(compteId)}/rattrapage`, {
    method: 'POST', body: JSON.stringify({ depuis }),
  }));
}

export async function debrancherCalendly(tenantId: string, compteId: string): Promise<IntegrationCalendlyVue> {
  return integrationCalendlyDe(await request<unknown>(`${base(tenantId)}/${encodeURIComponent(compteId)}`, { method: 'DELETE' }));
}
