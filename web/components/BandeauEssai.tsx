'use client';

import Link from 'next/link';
import { useLocale, useT } from '@/lib/i18n';
import { essaiEnCours, essaiTermineRecent, jourDeFin, joursDEssai, nomDeLOffre, type VueOffre } from '@/lib/offre';

/**
 * LE BANDEAU DE L'ESSAI GRATUIT SANS CARTE (Julien, 2026-12-17 : un bandeau et deux e-mails), sur toutes les pages de la
 * console, pour tous les membres : la formule essayée et le jour où l'essai finit. Un administrateur a le geste, « Payer
 * la formule », qui mène à la page Offre (mensuel ou annuel, puis la page de Stripe) ; un membre lit seulement. L'essai
 * terminé sans paiement (2026-12-18), l'espace revenu en formule Free : le bandeau le dit, sur les pages restées ouvertes
 * (l'accueil, la page Offre), pendant trente jours (`BANDEAU_FIN_ESSAI_JOURS`), et « Reprendre la formule » mène au
 * paiement ; les pages fermées ont leur écran (`EssaiTermine`). Hors essai, ou sur une API d'avant : aucun bandeau.
 */
export function BandeauEssai({ vue, admin, pageFermee = false }: {
  vue: VueOffre | null | undefined; admin: boolean;
  /** La page est fermée par l'offre : l'écran de l'essai terminé (`EssaiTermine`) le dit déjà, le bandeau se tait. */
  pageFermee?: boolean;
}) {
  const t = useT();
  const { locale } = useLocale();
  const essai = essaiEnCours(vue);
  const fini = essai === null ? essaiTermineRecent(vue) : null;
  if (fini !== null && pageFermee) return null;
  if (fini !== null) {
    const nomFini = nomDeLOffre(fini.formule, t);
    return (
      <div className="shrink-0 border-b border-alerte-300 bg-alerte-50 px-4 py-2 text-alerte-900 sm:px-6" data-testid="bandeau-essai" data-etat="termine" data-formule={fini.formule}>
        <div className="mx-auto flex w-full max-w-liste flex-wrap items-center gap-3 text-sm">
          <span>
            {t(`Votre essai de la formule ${nomFini} s’est terminé le ${jourDeFin(fini.finLe, locale)} : votre espace est en formule Free, rien n’est effacé.`,
              `Your ${nomFini} plan trial ended on ${jourDeFin(fini.finLe, locale)}: your workspace is on the Free plan, nothing is deleted.`)}
          </span>
          {admin && (
            <Link href="/offre#payer" data-testid="bandeau-essai-payer"
              className="ml-auto rounded-controle bg-ink-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-ink-700">
              {t(`Reprendre la formule ${nomFini}`, `Resume the ${nomFini} plan`)}
            </Link>
          )}
        </div>
      </div>
    );
  }
  if (essai === null) return null;
  const nom = nomDeLOffre(essai.formule, t);
  const jours = joursDEssai(vue, essai.formule);
  return (
    <div className="shrink-0 border-b border-brand-200 bg-brand-50 px-4 py-2 text-ink-900 sm:px-6" data-testid="bandeau-essai" data-etat="en_cours" data-formule={essai.formule}>
      <div className="mx-auto flex w-full max-w-liste flex-wrap items-center gap-3 text-sm">
        <span>
          {essai.finLe === null
            // En attente du numéro (2026-12-18) : l'essai ne compte pas encore ses jours.
            ? t(`Formule ${nom} choisie : votre essai gratuit de ${jours} jours, sans carte, démarrera à la connexion de votre numéro WhatsApp.`,
              `${nom} plan chosen: your ${jours}-day free trial, no card needed, will start when your WhatsApp number is connected.`)
            : t(`Essai gratuit de la formule ${nom} jusqu’au ${jourDeFin(essai.finLe, locale)}, sans carte. Sans paiement d’ici là, votre espace repasse en formule Free.`,
              `Free trial of the ${nom} plan until ${jourDeFin(essai.finLe, locale)}, no card needed. Without payment by then, your workspace goes back to the Free plan.`)}
        </span>
        {admin && (
          <Link href="/offre#payer" data-testid="bandeau-essai-payer"
            className="ml-auto rounded-controle bg-ink-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-ink-700">
            {t(`Payer la formule ${nom}`, `Pay for the ${nom} plan`)}
          </Link>
        )}
      </div>
    </div>
  );
}
