'use client';

import type { OffreWhatsapp } from '../api-credit-whatsapp';
import { request } from '../http';
import type { NomOffre } from '../offre';
import type { OptionAgence } from '../partage/options-agence';
import { appelOps } from './compte';
import type { ApercuDeRattachement, CompteLu, ReponseApercu } from '../partage/comptes';

/**
 * LES CLIENTS D'UNE AGENCE (0367) : la page « Clients » de la console, et l'onglet « Agences » de `/ops`. Les formules gardent
 * le nom de la base (`base`), comme le serveur (`FORMULES_AGENCE`, `src/agences/store.pg.ts`).
 */
export const FORMULES_AGENCE = ['base', 'solo', 'pro'] as const;
export type FormuleAgence = (typeof FORMULES_AGENCE)[number];
/** La formule telle que l'écran la nomme (`nomDeLOffre`). */
export const offreDeLaFormule = (f: FormuleAgence): NomOffre => (f === 'base' ? 'free' : f);

/** L'IA d'un client (0373), payée par le Crédit IA de l'agence : fermée, un budget donné une fois, ou illimitée. */
export const MODES_IA = ['aucune', 'budget', 'illimite'] as const;
export type ModeIa = (typeof MODES_IA)[number];
/** Le budget part en euros entiers ; redonné à qui en a déjà un, il s'y ajoute. */
export type ReglageIa = { mode: 'aucune' | 'illimite' } | { mode: 'budget'; euros: number };
/** Les bornes du serveur (`src/http/clients-agence.ts`). */
export const BUDGET_IA_MAX_EUROS = 10_000;

export interface ClientAgence {
  id: string;
  code: string;
  nom: string;
  formule: FormuleAgence;
  /** Une formule plus haute, arrêtée : il la garde jusqu'à la fin de son mois payé. Absente d'une API plus ancienne. */
  formulePayee?: { formule: 'solo' | 'pro'; jusquAu: string } | null;
  /** Le crédit de l'agence ne paie pas sa formule : il est en Free jusqu'à la recharge. Absent d'une API d'avant la 0389. */
  sansCredit?: boolean;
  numero: { numero: string | null; etat: 'relie' | 'delie' | 'coupe'; statutMeta: string | null } | null;
  ia: { mode: ModeIa; donneMicroEur: number; resteMicroEur: number; coutDuMoisMicroEur: number };
  creditMessagesMicroEur: number;
  utilisateurs: number;
  /**
   * La ligne de crédit que l'agence prend pour lui (0386) : `prise`, ou `arretee` et payée jusqu'à `jusquAu`. `numeroDessus` : son numéro
   * passe par elle ; vrai sans `etat`, elle est finie et plus rien ne part. Absente d'une API plus ancienne.
   */
  ligne?: { etat: 'prise' | 'arretee' | null; jusquAu: string | null; numeroDessus: boolean; sansCredit?: boolean };
}
/** Le prix d'une ligne de crédit au mois, et ses recharges, hors taxe. */
export interface LigneAVendre { enVente: boolean; prixCentimes: number; recharges: Array<{ offre: OffreWhatsapp; htCentimes: number }> }
export interface ClientsAgence { agence: { nom: string; plafondFree: number; suspendue: boolean }; clients: ClientAgence[]; ligne?: LigneAVendre }
/** Un client que l'agence paie : en Solo ou en Pro, son numéro relié, et son crédit qui suffit. */
export const estPayant = (c: ClientAgence): boolean => c.formule !== 'base' && c.sansCredit !== true && c.numero !== null && c.numero.etat !== 'delie';

const ecrire = <T>(chemin: string, method: 'POST' | 'PATCH' | 'PUT', corps: unknown): Promise<T> =>
  request<T>(chemin, { method, body: JSON.stringify(corps) });

export const lireClients = (tenantId: string): Promise<ClientsAgence> => request<ClientsAgence>(`/tenants/${tenantId}/clients`);
export const creerClient = (tenantId: string, nom: string, formule: FormuleAgence, ia: ReglageIa): Promise<{ id: string }> =>
  ecrire(`/tenants/${tenantId}/clients`, 'POST', { nom, formule, ia });
export const reglerIaClient = (tenantId: string, clientId: string, ia: ReglageIa): Promise<unknown> =>
  ecrire(`/tenants/${tenantId}/clients/${clientId}/ia`, 'PUT', ia);
export const changerFormuleClient = (tenantId: string, clientId: string, formule: FormuleAgence): Promise<unknown> =>
  ecrire(`/tenants/${tenantId}/clients/${clientId}`, 'PATCH', { formule });
export const choisirLigneClient = (tenantId: string, clientId: string, prise: boolean): Promise<unknown> =>
  ecrire(`/tenants/${tenantId}/clients/${clientId}/ligne`, 'PUT', { prise });
/** La page de Stripe où l'agence recharge la ligne de ce client avec sa carte. Le solde arrive par le webhook. */
export const rechargerLigneClient = (tenantId: string, clientId: string, offre: OffreWhatsapp): Promise<{ url: string }> =>
  ecrire(`/tenants/${tenantId}/clients/${clientId}/ligne/recharge`, 'POST', { offre });
/** Le compte invité administre l'espace du client. `emailSent` faux : l'invitation existe, l'e-mail n'est pas parti. */
export const inviterChezClient = (tenantId: string, clientId: string, email: string, nom: string): Promise<{ emailSent?: boolean }> =>
  ecrire(`/tenants/${tenantId}/clients/${clientId}/invitations`, 'POST', { email, ...(nom === '' ? {} : { nom }) });

/** La marque de l'agence (0377). `version` change à chaque envoi : la même des deux côtés, c'est que la dernière saisie est en ligne. */
export interface SaisieMarque {
  nom: string; couleur: string; emailSupport: string; sousDomaine: string; logo: string | null; icone: string | null;
  accueil: string | null; invitation: string | null; menuFonce: boolean; lienAide: string | null;
}
export interface VersionMarque extends SaisieMarque { version: string; le: string; par: string | null }
export interface MarqueAgence { proposee: VersionMarque | null; validee: VersionMarque | null; domaine: string | null; domainePropre?: string | null }
export const lireMarque = (tenantId: string): Promise<MarqueAgence> => request<MarqueAgence>(`/tenants/${tenantId}/clients/marque`);
export const publierMarque = (tenantId: string, m: SaisieMarque): Promise<Omit<MarqueAgence, 'domaine'>> =>
  ecrire(`/tenants/${tenantId}/clients/marque`, 'PUT', m);
/** Le domaine propre de l'agence (0383) : le serveur lit son DNS et le fait mener à son adresse neutre, ou dit ce qui manque. */
export const ouvrirDomaine = (tenantId: string, domaine: string): Promise<{ domainePropre: string }> =>
  ecrire(`/tenants/${tenantId}/clients/domaine`, 'PUT', { domaine });
export const retirerDomaine = (tenantId: string): Promise<unknown> => request(`/tenants/${tenantId}/clients/domaine`, { method: 'DELETE' });

export interface AgenceOps {
  id: string; tenantId: string; nom: string; plafondFree: number; suspendueLe: string | null;
  /** Absent d'une API plus ancienne. */
  options?: OptionAgence[];
  espace: string; abonnementVivant: boolean; clients: ClientAgence[];
  /** Absente d'une API d'avant la 0377. */
  marque?: Omit<MarqueAgence, 'domaine'> | null;
}
export interface ReglageAgence { nom: string; plafondFree: number; suspendue: boolean; note: string }

export const lireAgencesOps = (sessionOps: string): Promise<{ agences: AgenceOps[]; domaine?: string | null }> => appelOps(sessionOps, '/ops/agences');
/** Ouvre l'agence sur l'espace, ou la règle. L'avertissement dit un abonnement resté vivant chez Stripe. */
export const reglerAgenceOps = (sessionOps: string, tenantId: string, corps: ReglageAgence): Promise<{ avertissement: string | null }> =>
  appelOps(sessionOps, `/ops/agences/${encodeURIComponent(tenantId)}`, { method: 'PUT', corps });
export const retirerMarqueOps = (sessionOps: string, tenantId: string, note: string): Promise<unknown> =>
  appelOps(sessionOps, `/ops/agences/${encodeURIComponent(tenantId)}/marque/retrait`, { method: 'POST', corps: { note } });

/** Les comptes à plusieurs numéros, dans `/ops` (`src/http/ops-comptes.ts`) : les lire, voir ce qu'un rattachement donnerait, rattacher, détacher. */
export const lireComptesOps = (sessionOps: string): Promise<{ comptes: CompteLu[] }> => appelOps(sessionOps, '/ops/comptes');
const numeroDuCompte = (premier: string, espace: string): string => `/ops/comptes/${encodeURIComponent(premier)}/espaces/${encodeURIComponent(espace)}`;
/** L'aperçu : ce que le compte deviendrait, ou le refus et sa phrase. Le serveur joue le rattachement sans le garder. */
export const lireApercuCompteOps = (sessionOps: string, premier: string, espace: string): Promise<ReponseApercu> =>
  appelOps(sessionOps, `/ops/comptes/${encodeURIComponent(premier)}/rattachement?espace=${encodeURIComponent(espace)}`);
export const rattacherCompteOps = (sessionOps: string, premier: string, espace: string, note: string): Promise<{ apercu: ApercuDeRattachement }> =>
  appelOps(sessionOps, numeroDuCompte(premier, espace), { method: 'PUT', corps: { note } });
export const detacherCompteOps = (sessionOps: string, premier: string, espace: string, note: string): Promise<{ ok: boolean }> =>
  appelOps(sessionOps, numeroDuCompte(premier, espace), { method: 'DELETE', corps: { note } });
