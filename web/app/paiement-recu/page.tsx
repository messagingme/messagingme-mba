'use client';

import { useEffect, useState } from 'react';
import { Logo } from '@/components/Logo';
import { LocaleToggle } from '@/components/LocaleToggle';
import { TitrePage } from '@/components/TitrePage';
import { useT } from '@/lib/i18n';

/**
 * « /paiement-recu » (lot 4) : la page où Stripe renvoie après un réabonnement demandé à Claude
 * (`resubscribe_number`), et après une recharge du crédit IA demandée à Claude (`buy_credit`, `?produit=credit`, spec
 * offres v2 : la Free n'a plus la page Crédit IA), après une recharge du Crédit WhatsApp demandée à Claude (`buy_credit`,
 * `?produit=credit_whatsapp`), et après le paiement du Pro demandé à Claude (`subscribe_pro`, `?produit=pro`). Publique, sans session : le client de Claude Code n'a pas de session de
 * console ; le CSM de la console, lui, l'ouvre par le bouton de son panneau, dans un autre onglet (lot 12 de la parité des
 * deux CSM), d'où « votre conversation avec l’assistant », vrai des deux. Elle ne lit rien et n'affirme rien du paiement lui-même : c'est le webhook qui le confirme, et Claude le dit
 * (`get_number_subscription`, `get_credit`, `get_plan`).
 */
export default function PaiementRecuPage() {
  const t = useT();
  /** `null` tant que l'adresse n'est pas lue : la page ne dit rien avant de savoir. */
  const [abandon, setAbandon] = useState<boolean | null>(null);
  /**
   * Ce qui a été payé : le numéro (par défaut), le crédit IA ou la ligne de crédit (`buy_credit`), le Pro
   * (`subscribe_pro`), ou l'option ligne de crédit (`take_credit_line`, `?produit=option_credit_whatsapp`).
   */
  const [produit, setProduit] = useState<'numero' | 'credit' | 'credit_whatsapp' | 'pro' | 'solo' | 'option_credit_whatsapp'>('numero');
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setAbandon(q.get('abonnement') === 'abandon');
    const p = q.get('produit');
    setProduit(p === 'credit' || p === 'credit_whatsapp' || p === 'pro' || p === 'solo' || p === 'option_credit_whatsapp' ? p : 'numero');
  }, []);

  return (
    <main className="relative flex min-h-screen items-start justify-center px-4 py-12">
      <div className="absolute right-4 top-4"><LocaleToggle /></div>
      <div className="w-full max-w-formulaire">
        <Logo className="mx-auto mb-6 h-9 w-auto" />
        {abandon === null ? null : abandon ? (
          <div data-testid="paiement-abandonne">
            <TitrePage>{t('Paiement abandonné', 'Payment cancelled')}</TitrePage>
            <p className="mt-4 text-sm text-ink-700">{t('Rien n’a été prélevé. Revenez à votre conversation avec l’assistant : il peut vous redonner le lien quand vous voulez.', 'Nothing was charged. Go back to your conversation with the assistant: it can give you the link again whenever you want.')}</p>
          </div>
        ) : (
          <div data-testid="paiement-recu">
            <TitrePage>{t('Paiement reçu', 'Payment received')}</TitrePage>
            <p className="mt-4 text-sm text-ink-700">
              {produit === 'pro'
                ? t('Merci. Revenez à votre conversation avec l’assistant : il vous confirme le passage de votre espace en formule Pro dès que Stripe l’a validé, en général en quelques secondes.', 'Thank you. Go back to your conversation with the assistant: it confirms your workspace’s move to Pro as soon as Stripe has validated it, usually within seconds.')
                : produit === 'solo'
                ? t('Merci. Revenez à votre conversation avec l’assistant : il vous confirme le passage de votre espace en formule Solo dès que Stripe l’a validé, en général en quelques secondes.', 'Thank you. Go back to your conversation with the assistant: it confirms your workspace’s move to Solo as soon as Stripe has validated it, usually within seconds.')
                : produit === 'credit'
                ? t('Merci. Revenez à votre conversation avec l’assistant : il vous confirme la recharge de votre crédit IA dès que Stripe l’a validée, en général en quelques secondes.', 'Thank you. Go back to your conversation with the assistant: it confirms your AI credit top-up as soon as Stripe has validated it, usually within seconds.')
                : produit === 'option_credit_whatsapp'
                ? t('Merci. Revenez à votre conversation avec l’assistant : il vous confirme votre option ligne de crédit dès que Stripe l’a validée, en général en quelques secondes, puis il vous donne le lien pour connecter votre numéro.', 'Thank you. Go back to your conversation with the assistant: it confirms your credit line option as soon as Stripe has validated it, usually within seconds, then gives you the link to connect your number.')
                : produit === 'credit_whatsapp'
                ? t('Merci. Revenez à votre conversation avec l’assistant : il vous confirme la recharge de votre ligne de crédit dès que Stripe l’a validée, en général en quelques secondes. Une campagne arrêtée faute de crédit repart d’elle-même.', 'Thank you. Go back to your conversation with the assistant: it confirms your credit line top-up as soon as Stripe has validated it, usually within seconds. A campaign stopped for lack of credit resumes on its own.')
                : t('Merci. Revenez à votre conversation avec l’assistant : il vous confirme le réabonnement de votre numéro dès que Stripe l’a validé, en général en quelques secondes.', 'Thank you. Go back to your conversation with the assistant: it confirms your number subscription as soon as Stripe has validated it, usually within seconds.')}
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
