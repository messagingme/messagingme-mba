'use client';

import { request } from './http';

/**
 * TOOLS > INTÉGRATIONS > WOOCOMMERCE (lot 1 du plan `2026-12-05-woocommerce-lot-1-branchement.md`, tâche 7 ; les routes :
 * `src/http/woocommerce.ts`) : l'état de la boutique, la demande du lien « Approuver », le débranchement, l'attestation.
 *
 * ⚠️ Importé EN DIRECT (`@/lib/api-woocommerce`), jamais ajouté au barrel `lib/api.ts`, comme `api-calendly`.
 * ⚠️ UNE RÉPONSE INATTENDUE (un proxy qui rend `{}`, une API plus ancienne que l'écran) se lit « aucune boutique »,
 * jamais comme une panne du rendu ; une lecture qui ÉCHOUE remonte son erreur.
 * 🔴 Aucune clé ne revient : le serveur n'en rend aucune.
 */

const base = (tenantId: string): string => `/tenants/${tenantId}/integrations/woocommerce`;

export interface BoutiqueWooVue {
  adresse: string;
  nom: string | null;
  etat: 'connectee' | 'coupee';
  brancheeLe: string | null;
  /** Nos deux webhooks de commande existent et sont actifs chez la boutique. */
  webhooksOk: boolean;
}

export interface DemandeWooVue {
  adresse: string;
  /** Le marchand est chez WordPress, ou la finalisation tourne : la carte se relit. */
  enCours: boolean;
  /** La raison d'un échec, lisible telle quelle. */
  echec: string | null;
}

export interface AttestationWooVue { coche: boolean; email: string | null; le: string | null }

export interface EtatWooVue {
  /** L'instance sait-elle brancher une boutique (chiffrement et adresse publique de l'API) ? */
  branchable: boolean;
  boutique: BoutiqueWooVue | null;
  demande: DemandeWooVue | null;
  attestation: AttestationWooVue | null;
}

const objet = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

export function lireEtatWoo(v: unknown): EtatWooVue {
  const e = objet(v);
  const b = objet(e.boutique);
  const d = objet(e.demande);
  const a = objet(e.attestation);
  const adresse = texte(b.adresse);
  const adresseDemande = texte(d.adresse);
  return {
    branchable: e.branchable === true,
    boutique: adresse === null ? null : {
      adresse, nom: texte(b.nom), etat: b.etat === 'connectee' ? 'connectee' : 'coupee', brancheeLe: texte(b.brancheeLe), webhooksOk: b.webhooksOk === true,
    },
    demande: adresseDemande === null ? null : { adresse: adresseDemande, enCours: d.enCours === true, echec: texte(d.echec) },
    attestation: typeof a.coche === 'boolean' ? { coche: a.coche, email: texte(a.email), le: texte(a.le) } : null,
  };
}

export async function lireWoo(tenantId: string): Promise<EtatWooVue> {
  return lireEtatWoo(await request<unknown>(base(tenantId)));
}

/** Le lien de l'écran « Approuver » de WordPress, à ouvrir connecté en administrateur de la boutique. */
export async function demanderBranchementWoo(tenantId: string, adresse: string): Promise<{ lien: string }> {
  const r = objet(await request<unknown>(base(tenantId), { method: 'POST', body: JSON.stringify({ adresse }) }));
  const lien = texte(r.lien);
  if (lien === null || !/^https:\/\//.test(lien)) throw new Error('Le lien de branchement n’a pas été rendu : réessayez.');
  return { lien };
}

/** Débranche ; rend le nom de la clé REST que le marchand supprime lui-même dans WooCommerce. */
export async function debrancherWoo(tenantId: string): Promise<{ cleARevoquer: string | null }> {
  const r = objet(await request<unknown>(base(tenantId), { method: 'DELETE' }));
  return { cleARevoquer: texte(r.cleARevoquer) };
}

export async function attesterWoo(tenantId: string, coche: boolean, langue: 'fr' | 'en'): Promise<void> {
  await request<unknown>(`${base(tenantId)}/attestation`, { method: 'POST', body: JSON.stringify({ coche, langue }) });
}
