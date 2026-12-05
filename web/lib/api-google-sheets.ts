'use client';

import { request } from './http';

/**
 * TOOLS > INTÉGRATIONS > GOOGLE SHEETS (tâche 7 du plan `2026-12-04-integration-google-sheets.md` ; les routes :
 * `src/http/integration-google-sheets.ts`) : le compte Google de l'espace, ses Sheets, et les onglets d'une Sheet pour le
 * panneau de l'action.
 *
 * ⚠️ Importé EN DIRECT (`@/lib/api-google-sheets`), jamais ajouté au barrel `lib/api.ts`, comme `api-calendly`.
 * ⚠️ UNE RÉPONSE INATTENDUE (une API plus ancienne que l'écran) se lit « rien de connecté », jamais comme une panne du
 * rendu ; une lecture qui ÉCHOUE remonte son erreur.
 * 🔴 Le jeton de rafraîchissement ne revient jamais : le serveur ne le rend pas. Le jeton d'accès du sélecteur ne sert
 * qu'à ouvrir le sélecteur de Google, chez le membre qui a connecté le compte.
 */

const base = (tenantId: string): string => `/tenants/${tenantId}/integrations/google-sheets`;

export interface ConnexionGoogleVue {
  email: string;
  connecteParEmail: string | null;
  etat: 'valide' | 'refuse';
  connecteLe: string | null;
  refuseLe: string | null;
  /** Le membre de la session est-il celui qui a connecté le compte (le seul à ouvrir le sélecteur) ? */
  estMoi: boolean;
}

export interface SheetGoogleVue { spreadsheetId: string; nom: string; choisieLe: string | null }

export interface SelecteurGoogle { clientId: string; cleApi: string; numeroProjet: string; droit: string }

export interface IntegrationGoogleSheetsVue {
  /** L'instance sait-elle connecter Google (secret du client OAuth, clé du sélecteur, chiffrement) ? */
  disponible: boolean;
  connexion: ConnexionGoogleVue | null;
  sheets: SheetGoogleVue[];
  selecteur: SelecteurGoogle | null;
}

export interface OngletGoogleVue { onglet: string; entetes: string[] }

const objet = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function connexionDe(v: unknown): ConnexionGoogleVue | null {
  const c = objet(v);
  const email = texte(c.email);
  if (email === null) return null;
  return {
    email,
    connecteParEmail: texte(c.connecteParEmail),
    etat: c.etat === 'refuse' ? 'refuse' : 'valide',
    connecteLe: texte(c.connecteLe),
    refuseLe: texte(c.refuseLe),
    estMoi: c.estMoi === true,
  };
}

function sheetDe(v: unknown): SheetGoogleVue | null {
  const s = objet(v);
  const id = texte(s.spreadsheetId);
  return id === null ? null : { spreadsheetId: id, nom: texte(s.nom) ?? id, choisieLe: texte(s.choisieLe) };
}

function selecteurDe(v: unknown): SelecteurGoogle | null {
  const s = objet(v);
  const clientId = texte(s.clientId);
  const cleApi = texte(s.cleApi);
  const numeroProjet = texte(s.numeroProjet);
  const droit = texte(s.droit);
  return clientId && cleApi && numeroProjet && droit ? { clientId, cleApi, numeroProjet, droit } : null;
}

/** La vue lue de la réponse, champ par champ : ce qui manque ou ne convient pas prend sa valeur « rien de connecté ». */
export function integrationGoogleSheetsDe(v: unknown): IntegrationGoogleSheetsVue {
  const r = objet(v);
  return {
    disponible: r.disponible === true,
    connexion: connexionDe(r.connexion),
    sheets: Array.isArray(r.sheets) ? r.sheets.map(sheetDe).filter((s): s is SheetGoogleVue => s !== null) : [],
    selecteur: selecteurDe(r.selecteur),
  };
}

export async function lireGoogleSheets(tenantId: string): Promise<IntegrationGoogleSheetsVue> {
  return integrationGoogleSheetsDe(await request<unknown>(base(tenantId)));
}

/**
 * Le code de la fenêtre de connexion de Google, échangé par le serveur contre l'accès durable au compte. L'origine de la
 * page part avec lui : le serveur ne la reprend comme adresse de retour que si c'est une page de la console.
 */
export async function connecterGoogle(tenantId: string, code: string): Promise<IntegrationGoogleSheetsVue> {
  return integrationGoogleSheetsDe(await request<unknown>(`${base(tenantId)}/connexion`, {
    method: 'POST', body: JSON.stringify({ code, origine: window.location.origin }),
  }));
}

export async function deconnecterGoogle(tenantId: string): Promise<IntegrationGoogleSheetsVue> {
  return integrationGoogleSheetsDe(await request<unknown>(`${base(tenantId)}/connexion`, { method: 'DELETE' }));
}

/** Le jeton d'accès qui ouvre le sélecteur de Google : au seul membre qui a connecté le compte. */
export async function jetonDuSelecteur(tenantId: string): Promise<string> {
  const r = objet(await request<unknown>(`${base(tenantId)}/jeton-selecteur`));
  const jeton = texte(r.jeton);
  if (jeton === null) throw new Error('Google n’a pas rendu de jeton pour le sélecteur.');
  return jeton;
}

export async function ajouterSheet(tenantId: string, spreadsheetId: string): Promise<IntegrationGoogleSheetsVue> {
  return integrationGoogleSheetsDe(await request<unknown>(`${base(tenantId)}/sheets`, { method: 'POST', body: JSON.stringify({ spreadsheetId }) }));
}

export async function retirerSheet(tenantId: string, spreadsheetId: string): Promise<IntegrationGoogleSheetsVue> {
  return integrationGoogleSheetsDe(await request<unknown>(`${base(tenantId)}/sheets/${encodeURIComponent(spreadsheetId)}`, { method: 'DELETE' }));
}

/** Les onglets d'une Sheet choisie et leur première ligne (les en-têtes), pour le panneau de l'action. */
export async function ongletsDeLaSheet(tenantId: string, spreadsheetId: string): Promise<OngletGoogleVue[]> {
  const r = objet(await request<unknown>(`${base(tenantId)}/sheets/${encodeURIComponent(spreadsheetId)}/onglets`));
  return (Array.isArray(r.onglets) ? r.onglets : []).flatMap((o) => {
    const x = objet(o);
    const onglet = texte(x.onglet);
    return onglet === null ? [] : [{ onglet, entetes: Array.isArray(x.entetes) ? x.entetes.filter((e): e is string => typeof e === 'string') : [] }];
  });
}
