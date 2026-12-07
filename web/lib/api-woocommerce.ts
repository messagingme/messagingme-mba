'use client';

import { request } from './http';
import { lireApercu, type ApercuLigneShopify } from './api-shopify';
import type { ApercuRepriseVue, RepriseShopifyVue } from './partage/reprise-shopify';
import { estAutomationWoo, type AutomationWoo } from './partage/woocommerce-messages';

/**
 * TOOLS > INTÉGRATIONS > WOOCOMMERCE (lot 1 du plan `2026-12-05-woocommerce-lot-1-branchement.md`, tâche 7 ; les routes :
 * `src/http/woocommerce.ts`) : l'état de la boutique, la demande du lien « Approuver », le débranchement, l'attestation ;
 * au lot 2, les lignes des deux automations et leur interrupteur.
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

export interface AttestationWooVue { coche: boolean; email: string | null; le: string | null; adresse: string | null }

/** Une automation (lot 2) : les champs d'une ligne Shopify, une seule lecture des statuts de Meta (`etatDeLAutomation`). */
export interface LigneWooVue {
  evenement: AutomationWoo;
  actif: boolean;
  workflowId: string;
  modele: string | null;
  etatChezMeta: string | null;
  versionProgrammee: boolean;
  apercu: ApercuLigneShopify | null;
}

export interface EtatWooVue {
  /** L'instance sait-elle brancher une boutique (chiffrement et adresse publique de l'API) ? */
  branchable: boolean;
  boutique: BoutiqueWooVue | null;
  demande: DemandeWooVue | null;
  attestation: AttestationWooVue | null;
  /** Vide avant le lot 2 (une API plus ancienne que l'écran) ou tant qu'aucune automation n'est créée. */
  lignes: LigneWooVue[];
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
    attestation: typeof a.coche === 'boolean' ? { coche: a.coche, email: texte(a.email), le: texte(a.le), adresse: texte(a.adresse) } : null,
    lignes: Array.isArray(e.lignes) ? e.lignes.flatMap(lireLigneWoo) : [],
  };
}

/** Une ligne lue défensivement : sans automation connue, interrupteur ou scénario, elle est écartée. */
function lireLigneWoo(x: unknown): LigneWooVue[] {
  const l = objet(x);
  if (!estAutomationWoo(l.evenement) || typeof l.actif !== 'boolean' || typeof l.workflowId !== 'string') return [];
  return [{
    evenement: l.evenement, actif: l.actif, workflowId: l.workflowId, modele: texte(l.modele), etatChezMeta: texte(l.etatChezMeta),
    versionProgrammee: l.versionProgrammee === true, apercu: lireApercu(l.apercu),
  }];
}

/** L'interrupteur d'une automation : allumer exige l'attestation (409 dit pourquoi, sur la ligne). */
export async function reglerLigneWoo(tenantId: string, evenement: AutomationWoo, actif: boolean): Promise<void> {
  await request<unknown>(`${base(tenantId)}/lignes/${evenement}`, { method: 'PUT', body: JSON.stringify({ actif }) });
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

/**
 * LE RATTRAPAGE DES COMMANDES PASSÉES (lot 3) : l'aperçu lit la boutique sans rien écrire, le lancement inscrit le
 * rattrapage (le worker le fait), l'état se relit. Les mêmes vues que Shopify (le moteur commun) ; une API plus ancienne
 * rend 404, et l'écran n'en montre alors rien (`routeInconnue`).
 */
export function apercuRattrapageWoo(tenantId: string): Promise<ApercuRepriseVue> {
  return request(`${base(tenantId)}/commandes/apercu`);
}

export async function lancerRattrapageWoo(tenantId: string): Promise<RepriseShopifyVue> {
  return (await request<{ reprise: RepriseShopifyVue }>(`${base(tenantId)}/commandes/rattrapage`, { method: 'POST', body: '{}' })).reprise;
}

export async function lireRattrapageWoo(tenantId: string): Promise<RepriseShopifyVue | null> {
  return (await request<{ reprise: RepriseShopifyVue | null }>(`${base(tenantId)}/commandes/rattrapage`)).reprise ?? null;
}

export async function attesterWoo(tenantId: string, coche: boolean, langue: 'fr' | 'en'): Promise<void> {
  await request<unknown>(`${base(tenantId)}/attestation`, { method: 'POST', body: JSON.stringify({ coche, langue }) });
}
