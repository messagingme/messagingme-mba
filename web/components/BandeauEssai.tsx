'use client';

import Link from 'next/link';
import { useLocale, useT } from '@/lib/i18n';
import { essaiEnCours, jourDeFin, nomDeLOffre, type VueOffre } from '@/lib/offre';

/**
 * LE BANDEAU DE L'ESSAI GRATUIT SANS CARTE (Julien, 2026-12-17 : un bandeau et deux e-mails), sur toutes les pages de la
 * console, pour tous les membres : la formule essayée et le jour où l'essai finit. Un administrateur a le geste, « Payer
 * la formule », qui mène à la page Offre (mensuel ou annuel, puis la page de Stripe) ; un membre lit seulement. Hors
 * essai, l'essai fini (l'espace est revenu en formule Free, la page Offre le dit) ou sur une API d'avant : aucun bandeau.
 */
export function BandeauEssai({ vue, admin }: { vue: VueOffre | null | undefined; admin: boolean }) {
  const t = useT();
  const { locale } = useLocale();
  const essai = essaiEnCours(vue);
  if (essai === null) return null;
  const nom = nomDeLOffre(essai.formule, t);
  return (
    <div className="shrink-0 border-b border-brand-200 bg-brand-50 px-4 py-2 text-ink-900 sm:px-6" data-testid="bandeau-essai" data-formule={essai.formule}>
      <div className="mx-auto flex w-full max-w-liste flex-wrap items-center gap-3 text-sm">
        <span>
          {t(`Essai gratuit de la formule ${nom} jusqu’au ${jourDeFin(essai.finLe, locale)}, sans carte. Sans paiement d’ici là, votre espace repasse en formule Free.`,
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
