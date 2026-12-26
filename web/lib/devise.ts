import { request } from './http';
import { lireOffre } from './api/offre';
import { PAYS_STORAGE_KEY } from './locale';
import type { VueOffre } from './offre';
import { deviseDuPays, estDevise, type Devise } from './partage/devises';
import { getSession } from './session';

/** Retient la devise des abonnements de l'espace : `choisie` par la personne, ou proposée d'après son pays. */
export async function retenirDevise(tenantId: string, devise: Devise, choisie: boolean): Promise<Devise> {
  const r = await request<{ devise?: unknown }>(`/tenants/${tenantId}/offre/devise`, { method: 'POST', body: JSON.stringify({ devise, choisie }) });
  return estDevise(r.devise) ? r.devise : devise;
}

/** Au-delà, la page s'ouvre en euros : un prix d'une autre devise ne vaut pas d'attendre. */
const ATTENTE_PAYS_MS = 2_000;

/** Le pays du visiteur (`app/pays/route.ts`), gardé le temps de l'onglet ; `null` s'il est inconnu ou tarde trop. */
export async function paysDuVisiteur(): Promise<string | null> {
  try {
    const garde = window.sessionStorage.getItem(PAYS_STORAGE_KEY);
    if (garde !== null) return garde || null;
  } catch { /* mémoire indisponible : on demande */ }
  try {
    const corps = await (await fetch('/pays', { signal: AbortSignal.timeout(ATTENTE_PAYS_MS) })).json() as { pays?: unknown } | null;
    const pays = typeof corps?.pays === 'string' ? corps.pays : null;
    try { window.sessionStorage.setItem(PAYS_STORAGE_KEY, pays ?? ''); } catch { /* non bloquant */ }
    return pays;
  } catch {
    return null;
  }
}

const CLE_PROPOSEE = 'mba_devise_proposee';

/**
 * LA DEVISE PROPOSÉE D'APRÈS LE PAYS, à la première lecture de l'offre dans l'onglet (Julien, 2026-12-25 : « on propose la
 * devise par rapport à l'IP »). Le serveur ne la retient que sur un espace qui n'en a pas ; la vue est relue si elle a changé,
 * AVANT d'être rendue, pour qu'aucun prix ne passe de l'euro à une autre devise sous les yeux de la personne.
 * Rien tant qu'une seule devise est en vente, ni pour qui n'est pas administrateur. Une panne laisse la vue telle quelle.
 */
export async function proposerDevise(tenantId: string, vue: VueOffre | null): Promise<VueOffre | null> {
  if (vue === null || vue.devise.figee || vue.devise.enVente.length < 2) return vue;
  const session = getSession();
  if (session === null || session.role !== 'admin' || session.observation !== undefined) return vue;
  try {
    if (window.sessionStorage.getItem(CLE_PROPOSEE) === tenantId) return vue;
    const pays = await paysDuVisiteur();
    // Un pays qui n'a pas répondu se retient aussi : la relecture suivante de l'offre l'attendrait de nouveau.
    if (pays === null) { window.sessionStorage.setItem(CLE_PROPOSEE, tenantId); return vue; }
    const devise = deviseDuPays(pays);
    if (!vue.devise.enVente.includes(devise)) return vue;
    const retenue = await retenirDevise(tenantId, devise, false);
    window.sessionStorage.setItem(CLE_PROPOSEE, tenantId);
    return retenue === vue.devise.code ? vue : (await lireOffre(tenantId)) ?? vue;
  } catch {
    return vue;
  }
}
