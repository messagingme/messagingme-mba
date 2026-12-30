'use client';

import { changerEspace } from './api/compte';
import { pageDArrivee, saveSession } from './session';

/**
 * Entrer dans un autre espace du compte (le menu du compte, la page « Clients » d'une agence) : la session neuve REMPLACE
 * l'ancienne, puis un rechargement complet vers la page d'arrivée de CE rôle, pour qu'aucun état de l'ancien espace ne
 * survive en mémoire (listes, compteurs, brouillons). Un refus lève, et rien ne change.
 */
export async function basculerVers(tenantId: string, cible: string, page?: `/clients${string}` | '/connecter-whatsapp'): Promise<void> {
  const r = await changerEspace(tenantId, cible);
  saveSession({ token: r.token, email: r.user.email, role: r.user.role, tenantId: r.user.tenantId });
  window.location.assign(page ?? pageDArrivee(r.user.role));
}
