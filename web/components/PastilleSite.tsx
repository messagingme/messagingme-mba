'use client';

import { useT } from '@/lib/i18n';
import { estAdresseDeVisiteur } from '@/lib/partage/visiteur';

/**
 * « Site » : la conversation vient du chat du site du client. Rien pour un contact qui a une adresse WhatsApp. Un mot COURT dans chaque
 * langue : au téléphone, elle partage la ligne du nom avec les statuts.
 */
export function PastilleSite({ waId, className = '' }: { waId: string | null | undefined; className?: string }) {
  const t = useT();
  if (!waId || !estAdresseDeVisiteur(waId)) return null;
  return (
    <span
      data-testid="pastille-site"
      title={t('Conversation ouverte depuis le chat de votre site', 'Conversation started from the chat on your website')}
      className={`shrink-0 whitespace-nowrap rounded-full bg-ink-100 px-1.5 py-px text-xs font-medium text-ink-500 ${className}`}
    >
      {t('Site', 'Site')}
    </span>
  );
}
