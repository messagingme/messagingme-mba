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
  /** Les réservations de ce compte qui n'ont pu se rattacher à aucun contact, tous espaces confondus (API d'après 0345). */
  ignores: number;
  dernierIgnoreLe: string | null;
}

/** Les décisions des relances des invités sans RDV sur sept jours, par état et par cause (pilote Calendly du CSM, lot E). */
export interface DecisionRelanceVue {
  etat: string;
  motif: string | null;
  nombre: number;
}

/** Une relance à regarder : suspendue, abandonnée, non partie, ou confiée à la file et restée sans issue. */
export interface RelanceARegarderVue {
  automationNom: string;
  contactId: string | null;
  contactNom: string | null;
  /** Son numéro, pour le retrouver dans Contacts quand il n'a pas de nom. */
  contactNumero: string | null;
  echeanceLe: string;
  etat: string;
  motif: string | null;
}

export interface RelancesCalendlyVue {
  parEtat: DecisionRelanceVue[];
  aRegarder: RelanceARegarderVue[];
}

export interface IntegrationCalendlyVue {
  /** L'instance sait-elle brancher un compte (chiffrement et adresse publique de l'API) ? */
  disponible: boolean;
  comptes: CompteCalendlyVue[];
  /** Ce que les relances ont décidé ; `null` quand l'API est plus ancienne que l'écran (rien à montrer). */
  relances: RelancesCalendlyVue | null;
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

/** Une ligne lue de la réponse, ou `null` si elle ne se relit pas (elle est alors laissée de côté). */
function decisionDe(v: unknown): DecisionRelanceVue | null {
  const d = objet(v);
  const etat = texte(d.etat);
  const n = nombre(d.nombre);
  return etat === null || n === 0 ? null : { etat, motif: texte(d.motif), nombre: n };
}

function aRegarderDe(v: unknown): RelanceARegarderVue | null {
  const r = objet(v);
  const etat = texte(r.etat);
  const echeanceLe = texte(r.echeanceLe);
  if (etat === null || echeanceLe === null) return null;
  return {
    automationNom: texte(r.automationNom) ?? '',
    contactId: texte(r.contactId),
    contactNom: texte(r.contactNom),
    contactNumero: texte(r.contactNumero),
    echeanceLe,
    etat,
    motif: texte(r.motif),
  };
}

/** Le résumé des relances ; `null` quand la réponse n'en porte pas (une API d'avant le lot E). */
function relancesDe(v: unknown): RelancesCalendlyVue | null {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const liste = <T>(x: unknown, lire: (y: unknown) => T | null): T[] => (Array.isArray(x) ? x.map(lire).filter((y): y is T => y !== null) : []);
  return { parEtat: liste(r.parEtat, decisionDe), aRegarder: liste(r.aRegarder, aRegarderDe) };
}

/** La vue lue de la réponse, champ par champ : ce qui manque ou ne convient pas prend sa valeur « aucun compte ». */
export function integrationCalendlyDe(v: unknown): IntegrationCalendlyVue {
  const r = objet(v);
  return {
    disponible: r.disponible === true,
    comptes: Array.isArray(r.comptes) ? r.comptes.map(compteDe).filter((c): c is CompteCalendlyVue => c !== null) : [],
    relances: relancesDe(r.relances),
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
