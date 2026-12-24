import { RELIER_EN_COEXISTENCE, type Filiere } from '../application/comptes';
import { refus, type Issue } from '../lib/issue';
import { ESSAI_PRO_JOURS, ESSAI_SOLO_JOURS, type FormulePayee, type Offre } from './offres';

/**
 * L'ESSAI GRATUIT SANS CARTE (spec `docs/superpowers/specs/2026-12-17-essai-sans-carte-design.md`, Julien, 2026-12-17) :
 * « Essayer Solo 7 jours », « Essayer Pro 14 jours », un clic, la formule tout de suite, sans carte ni page de Stripe.
 * L'essai vit sur l'espace (migration 0363) et `offre_de_l_espace` le lit APRÈS les abonnements vivants : à la date de fin,
 * l'espace redevient Free sans que rien ne le bascule. Un seul essai par espace, Solo OU Pro, jamais après un abonnement
 * d'offre, ni en Business ou en Entreprise (décisions du 2026-12-17).
 */
export const JOURS_D_ESSAI: Readonly<Record<FormulePayee, number>> = { solo: ESSAI_SOLO_JOURS, pro: ESSAI_PRO_JOURS };

/**
 * L'essai d'un espace, en base : la formule essayée, son début et sa fin (passée ou à venir). `finLe` nul : l'essai est
 * EN ATTENTE, choisi mais pas encore lancé, faute de numéro rattaché (Julien, 2026-12-18 : « l'essai démarre quand il a
 * branché un numéro, pas avant ») ou de premier visiteur sur son chat (2026-12-24). Il compte alors comme en cours, sans
 * échéance ; sa formule se change encore.
 */
export interface EssaiEspace {
  formule: FormulePayee;
  debutLe: Date;
  finLe: Date | null;
}

/**
 * Le refus d'une formule payée à un numéro relié par QR code (filière application, 2026-10-22), le MÊME pour l'essai et
 * pour le paiement (`ouvrirPro`) : la coexistence passe le même numéro sur l'API, l'application WhatsApp Business gardée
 * (plan 2026-10-24, tâche 4). Le Solo aussi (spec du 2026-12-16) : ce qu'ouvre sa console passe par l'API.
 */
export function refusFiliereApplication(nom: string) {
  return refus(409, `La formule ${nom} passe par l’API WhatsApp officielle, avec un compte Meta Business : un numéro relié par QR code `
    + `n’y entre pas tel quel. Pour la formule ${nom}, ${RELIER_EN_COEXISTENCE}`,
  { code: 'filiere_application' });
}

export interface DepsEssai {
  /** La formule se paie-t-elle en ligne (ses prix Stripe posés) ? Un essai d'une formule qui ne s'achète pas n'a pas de suite. */
  enVente(formule: FormulePayee): boolean;
  offreDe(tenantId: string): Promise<Offre>;
  /** L'espace a-t-il déjà eu un abonnement d'offre, Solo ou Pro, même fini (`PgAbonnementsOffreStore.deLEspace`) ? */
  dejaEuUnAbonnement(tenantId: string): Promise<boolean>;
  /** La filière du numéro de l'espace (`ComptesApplication.filiereDe`) : `application`, un numéro relié par QR code. */
  filiereDe(tenantId: string): Promise<Filiere | null>;
  /**
   * `PgEssaisStore.demarrer` : pose l'essai si l'espace n'en a jamais eu, ou change la formule d'un essai EN ATTENTE ;
   * lancé tout de suite si l'espace a déjà un canal. Rend l'essai existant sinon.
   */
  demarrer(tenantId: string, formule: FormulePayee, jours: number): Promise<{ pose: boolean; essai: EssaiEspace; ligne?: true }>;
  /**
   * `PgEssaisStore.abandonner` : efface un essai EN ATTENTE (le retour en Free) ; sinon dit s'il est lancé, absent, ou
   * retenu par une ligne de crédit vivante (`ligne`).
   */
  abandonner(tenantId: string): Promise<'abandonne' | 'lance' | 'aucun' | 'ligne'>;
  /** L'offre en cache de cette copie, vidée pour que la console lise tout de suite la formule essayée. */
  invalider(tenantId: string): void;
  alerter(texte: string): Promise<void>;
  maintenant(): number;
  /** Le chat du site est-il ouvert à cet espace (`CHAT_SITE_ESPACES`) ? Absent : fermé, et rien n'en parle. */
  chatDuSite?(tenantId: string): boolean;
}

/**
 * Une ligne de crédit vivante retient l'essai Pro EN ATTENTE (relecture du 2026-12-18) : elle demande la formule Pro, la
 * quitter la laisserait payée sans droit.
 */
const REFUS_LIGNE = refus(409, 'Votre ligne de crédit demande la formule Pro : pour changer de formule, résiliez-la d’abord depuis l’onglet Ligne de crédit.', { code: 'ligne_de_credit' });

/** L'essai court : en attente du numéro (sans échéance), ou lancé et pas encore fini. */
export function essaiCourt(e: EssaiEspace, maintenant: number): boolean {
  return e.finLe === null || e.finLe.getTime() > maintenant;
}

/**
 * Ouvre l'essai d'une formule. Idempotent : le même essai, encore en cours, se rend tel quel (deux clics, deux onglets,
 * Claude et la console), sa fin jamais repoussée. En attente du numéro, une autre formule le remplace (le tunnel laisse
 * changer). Tout autre essai déjà pris (lancé, fini) est refusé. `finLe` nul : l'essai démarrera à la connexion du numéro, ou
 * au premier message du chat du site.
 */
export async function ouvrirEssai(d: DepsEssai, tenantId: string, formule: FormulePayee): Promise<Issue<{ formule: FormulePayee; finLe: string | null; nouveau: boolean }>> {
  if (!d.enVente(formule)) {
    return refus(503, `La formule ${formule === 'solo' ? 'Solo' : 'Pro'} n’est pas encore proposée en ligne : contactez-nous.`, { code: `${formule}_indisponible` });
  }
  const offre = await d.offreDe(tenantId);
  if (offre === 'business' || offre === 'entreprise') {
    return refus(409, `Votre espace est en offre ${offre === 'business' ? 'Business' : 'Entreprise'} : un essai n’y ajouterait rien.`, { code: 'offre_manuelle' });
  }
  // 🔴 La filière ICI, pas seulement dans `ouvrirPro` (relecture du lot A) : la route de l'essai n'y passe pas, et un numéro
  // relié par QR code recevait une formule qu'il ne peut pas servir.
  if ((await d.filiereDe(tenantId)) === 'application') return refusFiliereApplication(formule === 'solo' ? 'Solo' : 'Pro');
  if (await d.dejaEuUnAbonnement(tenantId)) {
    return refus(409, 'Votre espace a déjà eu une formule payée : l’essai gratuit n’est plus proposé. Vous pouvez reprendre la formule depuis la page Offre.', { code: 'deja_abonne' });
  }
  const { pose, essai, ligne } = await d.demarrer(tenantId, formule, JOURS_D_ESSAI[formule]);
  if (ligne) return REFUS_LIGNE;
  if (!pose && !(essaiCourt(essai, d.maintenant()) && essai.formule === formule)) {
    return refus(409, 'Votre espace a déjà eu son essai gratuit : la formule se paie depuis la page Offre.', { code: 'essai_deja_pris' });
  }
  d.invalider(tenantId);
  if (pose) {
    const quand = essai.finLe === null
      ? `il démarrera à la connexion du numéro${d.chatDuSite?.(tenantId) ? ' ou au premier message du chat du site' : ''}`
      : `jusqu'au ${essai.finLe.toISOString().slice(0, 10)}`;
    await d.alerter(`Nouvel essai ${formule === 'solo' ? 'Solo' : 'Pro'} sans carte : espace ${tenantId}, ${quand}.`);
  }
  // `nouveau` : posé par CET appel. Claude ouvre le paiement quand l'essai court déjà (le client veut payer).
  return { ok: true, valeur: { formule: essai.formule, finLe: essai.finLe === null ? null : essai.finLe.toISOString(), nouveau: pose } };
}

/**
 * Le retour en Free pendant le tunnel : l'essai EN ATTENTE s'efface, sans rien consommer (il n'a pas démarré). Lancé, il
 * est unique et ne s'abandonne pas (sa fin rend la Free d'elle-même). Sans essai, rien à faire.
 */
export async function abandonnerEssai(d: Pick<DepsEssai, 'abandonner' | 'invalider' | 'chatDuSite'>, tenantId: string): Promise<Issue<{ abandonne: boolean }>> {
  const r = await d.abandonner(tenantId);
  if (r === 'ligne') return REFUS_LIGNE;
  if (r === 'lance') {
    return refus(409, `Votre essai a ${d.chatDuSite?.(tenantId) ? 'déjà démarré' : 'démarré avec la connexion de votre numéro'} : il va jusqu’à son terme, puis votre espace revient en Free de lui-même.`, { code: 'essai_demarre' });
  }
  if (r === 'abandonne') d.invalider(tenantId);
  return { ok: true, valeur: { abandonne: r === 'abandonne' } };
}
