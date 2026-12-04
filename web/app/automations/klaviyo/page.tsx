'use client';

import { AppShell } from '@/components/AppShell';
import { AutomationsKlaviyo } from '@/components/AutomationsKlaviyo';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { useT } from '@/lib/i18n';

/**
 * SCÉNARIO > AUTOMATION > KLAVIYO (lot A de l'intégration Klaviyo, spec
 * `docs/superpowers/specs/2026-12-04-integration-klaviyo-design.md`) : ce qu'un marchand colle dans l'action Webhook
 * d'un flow Klaviyo pour envoyer un modèle WhatsApp ou lancer un scénario. Aucun branchement à faire avant : c'est
 * Klaviyo qui appelle l'API.
 */
export default function AutomationsKlaviyoPage() {
  return <AppShell active="automations-klaviyo">{(session) => <AutomationsKlaviyoInner tenantId={session.tenantId} />}</AppShell>;
}

function AutomationsKlaviyoInner({ tenantId }: { tenantId: string }) {
  const t = useT();
  return (
    <div className="max-w-formulaire space-y-6">
      <div>
        <TitrePage>{t('Automations Klaviyo', 'Klaviyo automations')}</TitrePage>
        <IntroPage>
          {t(
            'Un flow Klaviyo envoie un modèle WhatsApp, ou lance un scénario, au profil qui le traverse : un panier abandonné, une commande, une entrée dans un segment. Choisissez ce qui part, puis collez les trois éléments ci-dessous dans l’action Webhook du flow.',
            'A Klaviyo flow sends a WhatsApp template, or starts a scenario, to the profile going through it: an abandoned cart, an order, a profile joining a segment. Choose what goes out, then paste the three items below into the flow’s Webhook action.',
          )}
        </IntroPage>
      </div>
      <AutomationsKlaviyo tenantId={tenantId} />
    </div>
  );
}
