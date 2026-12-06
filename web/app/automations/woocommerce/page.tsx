'use client';

import { AppShell } from '@/components/AppShell';
import { AutomationsWoocommerce } from '@/components/AutomationsWoocommerce';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { useT } from '@/lib/i18n';

/**
 * SCÉNARIO > AUTOMATION > WOOCOMMERCE (intégration WooCommerce, lot 2) : les deux messages de commande de la boutique
 * branchée, leur interrupteur, leur état chez Meta et leur scénario.
 */
export default function AutomationsWoocommercePage() {
  return <AppShell active="automations-woocommerce">{(session) => <AutomationsWoocommerceInner tenantId={session.tenantId} />}</AppShell>;
}

function AutomationsWoocommerceInner({ tenantId }: { tenantId: string }) {
  const t = useT();
  return (
    <div className="max-w-formulaire space-y-6">
      <div>
        <TitrePage>{t('Automations WooCommerce', 'WooCommerce automations')}</TitrePage>
        <IntroPage>
          {t(
            'Quand une commande de votre boutique est payée, puis quand elle passe en « Terminée », votre client reçoit un message WhatsApp. Allumez chaque message ; son texte se règle dans son scénario.',
            'When an order from your store is paid, then when it moves to “Completed”, your customer gets a WhatsApp message. Turn each message on; its text is set in its scenario.',
          )}
        </IntroPage>
      </div>
      <AutomationsWoocommerce tenantId={tenantId} />
    </div>
  );
}
