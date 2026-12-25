import { z } from 'zod';
import { makeJournal, type AuditSink, type Journal } from '../audit/journal';
import type { AuditAction } from '../audit/store.pg';
import { estUuid } from '../http/scope';
import { refus, type Issue, type Refus } from '../lib/issue';
import { MESSAGE_NOM_ESPACE_INVALIDE, nomEspace } from '../user/nom-espace';
import { FORMULES_AGENCE, type Agence, type FormuleAgence, type ManqueCredit, type PgAgencesStore, type RefusAgence, type ReglageIa } from './store.pg';

/**
 * CE QU'UNE AGENCE FAIT D'UN CLIENT, écrit une fois pour ses deux portes : l'onglet « Clients » (`src/http/clients-agence.ts`),
 * et Claude (`src/mcp/outils-agence.ts`). Les refus, leurs phrases et les lignes de journal sont donc les mêmes partout.
 */
export interface DepsGestesAgence {
  agences: Pick<PgAgencesStore, 'contexte' | 'creerMarchand' | 'changerFormule' | 'choisirLigne' | 'reglerIa'>;
  /** La ligne de crédit d'un client (0386) : ses messages passent par elle, sans carte chez Meta. */
  ligne: {
    /** La fenêtre du partenaire est ouverte : sans elle, la ligne ne se prend pas. */
    enVente: boolean;
    /** Son numéro est déjà connecté avec sa carte chez Meta (`numeroAvecCarte`) : Meta refuse de l'y passer. */
    numeroAvecCarte(clientId: string): Promise<boolean>;
    /** La page de Stripe où l'agence `tenant` recharge ce client avec SA carte. Le client, déjà vérifié comme le sien. */
    recharger(tenant: string, clientId: string, corps: unknown, payeur: string): Promise<Issue<{ url: string }>>;
  };
  audit: AuditSink;
  /** Le cache de l'offre de CETTE copie : la formule change tout de suite ici, en moins de 30 s ailleurs. */
  invaliderOffre(tenantId: string): void;
  /** Le plafond de la clé de modèle du marchand suit son IA (`remonterPlafondApresRecharge`), en arrière-plan : Vercel est lent. */
  remonterCle(tenantId: string): void;
}

/** Qui agit, pour le journal : la requête d'une route, ou `{ auth: { userId } }` ailleurs. */
export type Acteur = Parameters<Journal>[1];

/** Ce que la porte a vérifié, et que chaque geste reçoit. */
export interface Contexte { tenant: string; agence: Agence; clientId: string }

const formule = z.enum(FORMULES_AGENCE);
/** Un budget se donne en euros entiers : 1 € au moins, ce qu'il faut pour ouvrir la clé de modèle de l'espace. */
export const BUDGET_IA_MAX_EUROS = 10_000;
export const ia = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('aucune') }).strict(),
  z.object({ mode: z.literal('illimite') }).strict(),
  z.object({ mode: z.literal('budget'), euros: z.number().int().min(1).max(BUDGET_IA_MAX_EUROS) }).strict(),
]);
const reglageDe = (l: z.infer<typeof ia>): ReglageIa => (l.mode === 'budget' ? { mode: 'budget', montantMicroEur: l.euros * 1_000_000 } : l);
const ATTENDU_IA = `ia requise : { mode: "aucune" }, { mode: "illimite" } ou { mode: "budget", euros: un nombre entier de 1 à ${BUDGET_IA_MAX_EUROS} }`;
export const corpsCreation = z.object({ nom: nomEspace, formule, ia }).strict();
export const corpsFormule = z.object({ formule }).strict();
export const corpsLigne = z.object({ prise: z.boolean() }).strict();
const FORMULES_LUES = FORMULES_AGENCE.join(', ');

export const CLIENT_INCONNU = refus(404, 'client introuvable');
/** 🔴 `manque_centimes` : ce que l'écran et Claude disent de recharger. La phrase et le nombre viennent du même calcul (`coutDuChoix`). */
export const creditInsuffisant = (centimes: number): Refus => refus(409,
  `Il manque ${(centimes / 100).toLocaleString('fr-FR', { minimumFractionDigits: centimes % 100 === 0 ? 0 : 2 })} € de crédit pour ce choix. Rechargez-le dans « Facturation », puis recommencez.`,
  { code: 'credit_insuffisant', manque_centimes: centimes });
const LIGNE_INDISPONIBLE = refus(503, 'La ligne de crédit n’est pas encore disponible pour vos clients.', { code: 'ligne_indisponible' });
const LIGNE_TROP_TARD = refus(409, 'Le numéro de ce client est déjà connecté avec sa carte chez Meta : il ne peut plus passer sur la ligne de crédit.', { code: 'numero_avec_carte' });
const refusDe = (r: RefusAgence | ManqueCredit, plafondFree: number): Refus => {
  if (typeof r !== 'string') return creditInsuffisant(r.manque);
  if (r === 'suspendue') return refus(409, 'Votre compte agence est suspendu : vos clients se consultent, rien ne se modifie. Écrivez-nous.', { code: 'agence_suspendue' });
  if (r === 'plafond_free') return refus(409, `Vous avez atteint votre limite de ${plafondFree} clients en Free : choisissez une autre formule.`, { code: 'plafond_free', max: plafondFree });
  if (r === 'ligne') return refus(409, 'Arrêtez d’abord la ligne de crédit de ce client : elle ne va qu’avec la formule Pro, et vous la gardez jusqu’à la fin du mois payé.', { code: 'ligne_en_cours' });
  if (r === 'pas_pro') return refus(409, 'La ligne de crédit ne va qu’avec la formule Pro : passez d’abord ce client en Pro.', { code: 'ligne_hors_pro' });
  return CLIENT_INCONNU;
};

/**
 * 🔴 LA SEULE PORTE D'UN GESTE D'AGENCE : l'espace `tenant` a une agence et `clientId`, s'il est donné, est un de ses clients ; sinon
 * la même réponse pour un espace d'une autre agence, un client direct, l'espace de l'agence et un identifiant inventé. Suspendue, une
 * agence n'écrit rien.
 */
export async function contexteDuGeste(
  agences: DepsGestesAgence['agences'], tenant: string, clientId: string | undefined, ecrit: boolean,
): Promise<Issue<Contexte>> {
  if (clientId !== undefined && !estUuid(clientId)) return CLIENT_INCONNU;
  const lu = await agences.contexte(tenant, clientId ?? null);
  if (lu === null || (clientId !== undefined && !lu.estClient)) return CLIENT_INCONNU;
  if (ecrit && lu.agence.suspendueLe !== null) return refusDe('suspendue', lu.agence.plafondFree);
  return { ok: true, valeur: { tenant, agence: lu.agence, clientId: clientId?.toLowerCase() ?? '' } };
}

/** Une ligne au journal de l'agence, et la même à celui du marchand : chacun lit ce qui a été fait, et par qui. */
async function auxDeux(deps: DepsGestesAgence, par: Acteur, c: Contexte, clientId: string, action: AuditAction, detail: Record<string, unknown>): Promise<void> {
  const journal = makeJournal(deps.audit);
  for (const espace of [c.tenant, clientId]) await journal(espace, par, action, { kind: 'tenant', id: clientId }, detail);
}

export async function creerClient(deps: DepsGestesAgence, c: Contexte, par: Acteur, corps: unknown): Promise<Issue<{ id: string; nom: string; formule: FormuleAgence }>> {
  const lu = corpsCreation.safeParse(corps);
  if (!lu.success) {
    const sur = (champ: string): boolean => lu.error.issues.some((i) => i.path[0] === champ);
    return refus(400, sur('nom') ? MESSAGE_NOM_ESPACE_INVALIDE : sur('ia') ? ATTENDU_IA : `nom et formule requis (${FORMULES_LUES})`);
  }
  const r = await deps.agences.creerMarchand(c.agence.id, lu.data.nom, lu.data.formule, reglageDe(lu.data.ia));
  if (typeof r === 'string' || 'manque' in r) return refusDe(r, c.agence.plafondFree);
  await auxDeux(deps, par, c, r.id, 'agence.client_cree', { formule: lu.data.formule, ia: lu.data.ia.mode });
  return { ok: true, valeur: { id: r.id, nom: lu.data.nom, formule: lu.data.formule } };
}

export async function changerFormuleDuClient(deps: DepsGestesAgence, c: Contexte, par: Acteur, corps: unknown): Promise<Issue<{ id: string; formule: FormuleAgence; change: boolean }>> {
  const lu = corpsFormule.safeParse(corps);
  if (!lu.success) return refus(400, `formule requise (${FORMULES_LUES})`);
  const r = await deps.agences.changerFormule(c.agence.id, c.clientId, lu.data.formule);
  if (typeof r === 'string' || 'manque' in r) return refusDe(r, c.agence.plafondFree);
  deps.invaliderOffre(c.clientId);
  const change = r.avant !== lu.data.formule;
  if (change) await auxDeux(deps, par, c, c.clientId, 'agence.formule_changee', { formule: lu.data.formule, formuleAvant: r.avant });
  return { ok: true, valeur: { id: c.clientId, formule: lu.data.formule, change } };
}

export async function reglerIaDuClient(deps: DepsGestesAgence, c: Contexte, par: Acteur, corps: unknown): Promise<Issue<{ id: string; ia: ReglageIa['mode'] }>> {
  const lu = ia.safeParse(corps);
  if (!lu.success) return refus(400, ATTENDU_IA);
  const r = await deps.agences.reglerIa(c.agence.id, c.clientId, reglageDe(lu.data));
  if (typeof r === 'string') return refusDe(r, c.agence.plafondFree);
  if (lu.data.mode !== 'aucune') deps.remonterCle(c.clientId);
  // 🔴 Le montant ne va qu'au journal de l'agence : le marchand ne lit aucun euro (décision du 2026-12-23).
  const detail = { ia: lu.data.mode, iaAvant: r.avant };
  const cible = { kind: 'tenant' as const, id: c.clientId };
  const journal = makeJournal(deps.audit);
  await journal(c.tenant, par, 'agence.ia_reglee', cible, { ...detail, ...(lu.data.mode === 'budget' ? { euros: lu.data.euros } : {}) });
  await journal(c.clientId, par, 'agence.ia_reglee', cible, detail);
  return { ok: true, valeur: { id: c.clientId, ia: lu.data.mode } };
}

/** Ce qui empêche de prendre la ligne avant même d'écrire ; `null` : rien. La formule et le crédit se relisent sous le verrou de l'agence. */
export async function refusDePrendreLaLigne(deps: DepsGestesAgence, c: Contexte): Promise<Refus | null> {
  if (!deps.ligne.enVente) return LIGNE_INDISPONIBLE;
  return (await deps.ligne.numeroAvecCarte(c.clientId)) ? LIGNE_TROP_TARD : null;
}

/** Sa ligne de crédit, au mois. Prise, elle se choisit AVANT de connecter le numéro ; arrêtée, elle finit le mois payé. */
export async function choisirLigneDuClient(
  deps: DepsGestesAgence, c: Contexte, par: Acteur, corps: unknown,
): Promise<Issue<{ id: string; prise: boolean; jusquAu: string | null; change: boolean }>> {
  const lu = corpsLigne.safeParse(corps);
  if (!lu.success) return refus(400, 'prise requise : true ou false');
  const { prise } = lu.data;
  const non = prise ? await refusDePrendreLaLigne(deps, c) : null;
  if (non !== null) return non;
  const r = await deps.agences.choisirLigne(c.agence.id, c.clientId, prise);
  if (typeof r === 'string' || 'manque' in r) return refusDe(r, c.agence.plafondFree);
  const jusquAu = r.jusquAu?.toISOString() ?? null;
  if (r.change) await auxDeux(deps, par, c, c.clientId, prise ? 'agence.ligne_prise' : 'agence.ligne_arretee', prise ? {} : { jusquAu });
  return { ok: true, valeur: { id: c.clientId, prise, jusquAu, change: r.change } };
}
