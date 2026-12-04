'use client';

import Link from 'next/link';
import { useT } from '@/lib/i18n';
import { classesBouton } from '@/components/Bouton';

/**
 * LE VOLET « KLAVIYO » DE TOOLS > INTÉGRATIONS (lot A de l'intégration Klaviyo, 2026-12-04, demande de Julien). Comme
 * celui de Make, n8n et Zapier, il n'ajoute aucune mécanique : un flow Klaviyo appelle l'API, rien ne se branche avant.
 * Il oriente vers la page qui fabrique ce qu'on colle dans le flow, et vers la fiche du centre d'aide
 * (`docs/aide/fiches/envoyer-un-whatsapp-depuis-un-flow-klaviyo.md`). Le lot B y posera la clé Klaviyo (segments).
 */
export function IntegrationKlaviyo() {
  const t = useT();
  return (
    <div className="space-y-4" data-testid="integration-klaviyo">
      <div className="flex items-center justify-between gap-4" data-testid="klaviyo-envoi-flow">
        <span className="min-w-0 flex-1 text-sm text-ink-700">
          {t(
            'Un flow Klaviyo envoie un modèle WhatsApp, ou lance un scénario : préparez l’adresse, la clé et le corps à coller dans son action Webhook.',
            'A Klaviyo flow sends a WhatsApp template, or starts a scenario: prepare the address, the key and the body to paste into its Webhook action.',
          )}
        </span>
        <Link href="/automations/klaviyo" className={classesBouton('secondaire', 'petite', 'shrink-0 whitespace-nowrap')}>
          {t('Automation Klaviyo', 'Klaviyo automation')}
        </Link>
      </div>
      <a
        href={t('https://app.messagingme.fr/aide/envoyer-un-whatsapp-depuis-un-flow-klaviyo/', 'https://app.messagingme.fr/en/help/send-whatsapp-from-a-klaviyo-flow/')}
        target="_blank" rel="noopener noreferrer" data-testid="klaviyo-guide"
        className="inline-block text-sm font-medium text-brand-600 hover:underline"
      >
        {t('Le guide pas à pas', 'The step-by-step guide')}
      </a>
    </div>
  );
}
