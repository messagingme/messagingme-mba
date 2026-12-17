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

/** L'essai d'un espace, en base : la formule essayée, son début et sa fin (passée ou à venir). */
export interface EssaiEspace {
  formule: FormulePayee;
  debutLe: Date;
  finLe: Date;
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
  /** `PgEssaisStore.demarrer` : pose l'essai si l'espace n'en a jamais eu, rend l'essai existant sinon. */
  demarrer(tenantId: string, formule: FormulePayee, jours: number): Promise<{ pose: boolean; essai: EssaiEspace }>;
  /** L'offre en cache de cette copie, vidée pour que la console lise tout de suite la formule essayée. */
  invalider(tenantId: string): void;
  alerter(texte: string): Promise<void>;
  maintenant(): number;
}

/**
 * Ouvre l'essai d'une formule. Idempotent : le même essai, encore en cours, se rend tel quel (deux clics, deux onglets,
 * Claude et la console), sa fin jamais repoussée. Tout autre essai déjà pris (fini, ou d'une autre formule) est refusé.
 */
export async function ouvrirEssai(d: DepsEssai, tenantId: string, formule: FormulePayee): Promise<Issue<{ formule: FormulePayee; finLe: string; nouveau: boolean }>> {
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
  const { pose, essai } = await d.demarrer(tenantId, formule, JOURS_D_ESSAI[formule]);
  const enCours = essai.finLe.getTime() > d.maintenant();
  if (!pose && !(enCours && essai.formule === formule)) {
    return refus(409, 'Votre espace a déjà eu son essai gratuit : la formule se paie depuis la page Offre.', { code: 'essai_deja_pris' });
  }
  d.invalider(tenantId);
  if (pose) {
    await d.alerter(`Nouvel essai ${formule === 'solo' ? 'Solo' : 'Pro'} sans carte : espace ${tenantId}, jusqu'au ${essai.finLe.toISOString().slice(0, 10)}.`);
  }
  // `nouveau` : posé par CET appel. Claude ouvre le paiement quand l'essai court déjà (le client veut payer).
  return { ok: true, valeur: { formule: essai.formule, finLe: essai.finLe.toISOString(), nouveau: pose } };
}
