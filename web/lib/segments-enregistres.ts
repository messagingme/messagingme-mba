import { ApiError, request } from './http';
import type { ContactFilters } from './partage/contact-filters';

/**
 * LES SEGMENTS ENREGISTRÉS (spec du 2026-12-01) : des filtres du mini CRM gardés sous un nom, partagés par l'espace,
 * réappliqués dans le mini CRM et à l'audience d'une campagne (`GET|POST|PATCH|DELETE /tenants/:id/contacts/segments-enregistres`).
 *
 * 🔴 UN SEGMENT ILLISIBLE NE S'APPLIQUE JAMAIS : le serveur ne rend pas ses filtres (`filtres: null`), et appliquer des
 * filtres vides viserait tout l'espace. La lecture ci-dessous écarte aussi un segment lisible dont les filtres ne sont pas
 * un objet : il deviendrait illisible plutôt qu'un « tous ».
 */
export interface SegmentEnregistreVue {
  id: string;
  nom: string;
  /** `null` quand le segment est illisible. */
  filtres: ContactFilters | null;
  illisible: boolean;
}

/** La réponse de la liste, lue défensivement ; `null` si elle est illisible. */
export function segmentsEnregistresDe(v: unknown): SegmentEnregistreVue[] | null {
  if (!v || typeof v !== 'object' || !Array.isArray((v as { segments?: unknown }).segments)) return null;
  return (v as { segments: unknown[] }).segments.flatMap((e): SegmentEnregistreVue[] => {
    if (!e || typeof e !== 'object') return [];
    const x = e as Record<string, unknown>;
    if (typeof x.id !== 'string' || x.id === '' || typeof x.nom !== 'string' || x.nom === '') return [];
    const objet = x.filtres !== null && typeof x.filtres === 'object' && !Array.isArray(x.filtres);
    const lisible = x.illisible !== true && objet;
    return [{ id: x.id, nom: x.nom, filtres: lisible ? (x.filtres as ContactFilters) : null, illisible: !lisible }];
  });
}

const base = (tenantId: string): string => `/tenants/${tenantId}/contacts/segments-enregistres`;

/** Les segments de l'espace ; `null` si la route ne répond pas (API pas encore déployée, panne) : l'écran se cache. */
export async function chargerSegmentsEnregistres(tenantId: string): Promise<SegmentEnregistreVue[] | null> {
  try {
    return segmentsEnregistresDe(await request<unknown>(base(tenantId)));
  } catch {
    return null;
  }
}

/** Le message d'un refus de l'API, ou `defaut`. */
export function messageRefus(e: unknown, defaut: string): string {
  return e instanceof ApiError && e.message !== '' ? e.message : defaut;
}

export async function enregistrerSegment(tenantId: string, nom: string, filtres: ContactFilters): Promise<void> {
  await request<unknown>(base(tenantId), { method: 'POST', body: JSON.stringify({ nom, filtres }) });
}

export async function modifierSegment(tenantId: string, id: string, patch: { nom?: string; filtres?: ContactFilters }): Promise<void> {
  await request<unknown>(`${base(tenantId)}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

export async function supprimerSegment(tenantId: string, id: string): Promise<void> {
  await request<unknown>(`${base(tenantId)}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
