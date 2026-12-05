'use client';

import { request } from './http';

/**
 * TOOLS > INTÉGRATIONS > KLAVIYO, LES SEGMENTS (lot B, livraison B1-console ; les routes : `src/http/klaviyo.ts`) : l'état
 * du branchement, la clé privée collée avec l'attestation, les segments suivis, « Synchroniser maintenant », le
 * débranchement ; et, au lot C, la remontée des signaux WhatsApp (`signaux` dans la vue, `reglerSignauxKlaviyo`).
 *
 * ⚠️ Importé EN DIRECT (`@/lib/api-klaviyo`), jamais ajouté au barrel `lib/api.ts`, comme `api-shopify`.
 * ⚠️ UNE RÉPONSE INATTENDUE (un proxy qui rend `{}`, une API plus ancienne que l'écran) se lit « non branché », jamais
 * comme une panne du rendu (la leçon de `ErreursSysteme`) ; une lecture qui ÉCHOUE remonte son erreur.
 */

const base = (tenantId: string): string => `/tenants/${tenantId}/integrations/klaviyo`;

/**
 * Un branchement a changé (brancher, débrancher) : la barre (`AppShell`) en suit l'entrée Scénario > Automation > Klaviyo
 * sans recharger la page, au lieu de garder sa lecture d'avant.
 */
export const KLAVIYO_BRANCHEMENT_EVENT = 'mba:klaviyo-branchement';
export interface BranchementKlaviyo { tenantId: string; branchee: boolean }
function annoncerBranchement(tenantId: string, branchee: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<BranchementKlaviyo>(KLAVIYO_BRANCHEMENT_EVENT, { detail: { tenantId, branchee } }));
}

export interface SegmentKlaviyoVue {
  segmentId: string;
  nom: string;
  suivi: boolean;
  /** Supprimé chez Klaviyo : il ne se suit plus, son nom reste. */
  absent: boolean;
  /** La dernière lecture complète de ses membres. */
  luLe: string | null;
  /** Une lecture en cours, ou la dernière interrompue : les membres sont ceux de la dernière lecture complète. */
  partiel: boolean;
  /** Les profils Klaviyo du segment, et les fiches qui en sont membres. */
  membres: number;
  fiches: number;
  /** Les profils comptés, jamais gardés. */
  sansMobile: number;
  horsLimite: number;
}

export interface IntegrationKlaviyoVue {
  branchee: boolean;
  /** `cle_refusee` : Klaviyo a refusé la clé (révoquée, ou sans les droits de lecture), une nouvelle est attendue. */
  etat: 'branchee' | 'cle_refusee' | null;
  brancheeLe: string | null;
  attestation: { texte: string; email: string | null; le: string } | null;
  /** La phrase à cocher, telle que le serveur l'historisera ; vide sur une API plus ancienne. */
  texteAttestation: { fr: string; en: string };
  synchro: {
    synchroLe: string | null;
    enCours: boolean;
    refus: { code: string; message: string } | null;
    profilsLus: number;
    fichesCreees: number;
  };
  segments: SegmentKlaviyoVue[];
  segmentsMax: number;
  /**
   * La remontée des signaux WhatsApp vers Klaviyo (lot C). `null` : non branché, ou une API plus ancienne que l'écran, qui
   * ne l'annonce pas : la section ne s'affiche alors pas, et son geste n'est jamais appelé.
   */
  signaux: SignauxKlaviyoVue | null;
}

export interface SignauxKlaviyoVue {
  /** L'interrupteur « Envoyer les événements WhatsApp à Klaviyo ». */
  actifs: boolean;
  /** Joindre le résumé des conversations analysées (des propos des clients). */
  resume: boolean;
  /** La remontée suspendue : `cle` (Klaviyo a refusé la clé), `droits` (la clé n'a pas le droit Events). */
  refus: { cause: 'cle' | 'droits'; le: string } | null;
  envoyes: number;
  envoyesLe: string | null;
  /** Les signaux d'un contact sans profil Klaviyo connu (dans aucun segment suivi), jamais envoyés. */
  sansProfil: number;
  sansProfilLe: string | null;
}

const objet = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const nombre = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

function segmentDe(v: unknown): SegmentKlaviyoVue | null {
  const s = objet(v);
  const segmentId = texte(s.segmentId);
  const nom = texte(s.nom);
  if (segmentId === null || nom === null) return null;
  return {
    segmentId, nom, suivi: s.suivi === true, absent: s.absent === true, luLe: texte(s.luLe), partiel: s.partiel === true,
    membres: nombre(s.membres), fiches: nombre(s.fiches), sansMobile: nombre(s.sansMobile), horsLimite: nombre(s.horsLimite),
  };
}

/** L'annonce de la remontée : lue seulement si ses deux réglages sont des booléens, sinon `null` (section cachée). */
function signauxDe(v: unknown): SignauxKlaviyoVue | null {
  const s = objet(v);
  if (typeof s.actifs !== 'boolean' || typeof s.resume !== 'boolean') return null;
  const refus = objet(s.refus);
  const cause = refus.cause === 'cle' || refus.cause === 'droits' ? refus.cause : null;
  return {
    actifs: s.actifs,
    resume: s.resume,
    refus: cause !== null ? { cause, le: texte(refus.le) ?? '' } : null,
    envoyes: nombre(s.envoyes),
    envoyesLe: texte(s.envoyesLe),
    sansProfil: nombre(s.sansProfil),
    sansProfilLe: texte(s.sansProfilLe),
  };
}

/** La vue lue de la réponse, champ par champ : ce qui manque ou ne convient pas prend sa valeur « non branché ». */
export function integrationKlaviyoDe(v: unknown): IntegrationKlaviyoVue {
  const r = objet(v);
  const synchro = objet(r.synchro);
  const refus = objet(synchro.refus);
  const attestation = objet(r.attestation);
  const textes = objet(r.texteAttestation);
  const branchee = r.branchee === true;
  const texteAtteste = texte(attestation.texte);
  const atteste = texte(attestation.le);
  const message = texte(refus.message);
  return {
    branchee,
    etat: branchee && (r.etat === 'branchee' || r.etat === 'cle_refusee') ? r.etat : null,
    brancheeLe: texte(r.brancheeLe),
    attestation: texteAtteste !== null && atteste !== null ? { texte: texteAtteste, email: texte(attestation.email), le: atteste } : null,
    texteAttestation: { fr: texte(textes.fr) ?? '', en: texte(textes.en) ?? '' },
    synchro: {
      synchroLe: texte(synchro.synchroLe),
      enCours: synchro.enCours === true,
      refus: message !== null ? { code: texte(refus.code) ?? '', message } : null,
      profilsLus: nombre(synchro.profilsLus),
      fichesCreees: nombre(synchro.fichesCreees),
    },
    segments: Array.isArray(r.segments) ? r.segments.map(segmentDe).filter((s): s is SegmentKlaviyoVue => s !== null) : [],
    segmentsMax: nombre(r.segmentsMax) || 20,
    signaux: branchee ? signauxDe(r.signaux) : null,
  };
}

/** Le geste d'une synchronisation : la vue, et si une synchronisation vient de partir. */
export interface GesteKlaviyo { vue: IntegrationKlaviyoVue; lancee: boolean }
const gesteDe = (v: unknown): GesteKlaviyo => ({ vue: integrationKlaviyoDe(v), lancee: objet(v).lancee === true });

export async function lireKlaviyo(tenantId: string): Promise<IntegrationKlaviyoVue> {
  return integrationKlaviyoDe(await request<unknown>(base(tenantId)));
}

/** Brancher, ou remplacer la clé : Klaviyo l'essaie avant que le serveur la garde ; l'attestation est requise. */
export async function brancherKlaviyo(tenantId: string, cle: string, langue: 'fr' | 'en'): Promise<IntegrationKlaviyoVue> {
  const vue = integrationKlaviyoDe(await request<unknown>(`${base(tenantId)}/cle`, {
    method: 'PUT', body: JSON.stringify({ cle, attestation: true, langue }),
  }));
  annoncerBranchement(tenantId, vue.branchee);
  return vue;
}

export async function debrancherKlaviyo(tenantId: string): Promise<IntegrationKlaviyoVue> {
  const vue = integrationKlaviyoDe(await request<unknown>(base(tenantId), { method: 'DELETE' }));
  annoncerBranchement(tenantId, vue.branchee);
  return vue;
}

export async function suivreSegmentsKlaviyo(tenantId: string, suivis: readonly string[]): Promise<GesteKlaviyo> {
  return gesteDe(await request<unknown>(`${base(tenantId)}/segments`, { method: 'PUT', body: JSON.stringify({ suivis }) }));
}

/** La remontée des signaux (lot C) : l'interrupteur et l'option du résumé. Seulement si la vue l'a annoncée. */
export async function reglerSignauxKlaviyo(tenantId: string, r: { actifs: boolean; resume: boolean }): Promise<IntegrationKlaviyoVue> {
  return integrationKlaviyoDe(await request<unknown>(`${base(tenantId)}/signaux`, { method: 'PUT', body: JSON.stringify(r) }));
}

export async function synchroniserKlaviyo(tenantId: string): Promise<GesteKlaviyo> {
  return gesteDe(await request<unknown>(`${base(tenantId)}/synchroniser`, { method: 'POST', body: '{}' }));
}
