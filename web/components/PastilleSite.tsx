'use client';

import { Icone } from '@/components/Icone';
import { useT } from '@/lib/i18n';
import { estAdresseDeVisiteur } from '@/lib/partage/visiteur';

/**
 * « Site » : la conversation vient du chat du site du client. Rien pour un contact qui a une adresse WhatsApp.
 * `signe` : l'icône seule, comme la baguette de l'agent de Meta. Pour la liste de l'Inbox, où un mot prendrait sa place au nom : la
 * ligne porte déjà les statuts et l'heure. Le mot reste dit au lecteur d'écran.
 */
export function PastilleSite({ waId, className = '', signe = false }: { waId: string | null | undefined; className?: string; signe?: boolean }) {
  const t = useT();
  if (!waId || !estAdresseDeVisiteur(waId)) return null;
  const titre = t('Conversation ouverte depuis le chat de votre site', 'Conversation started from the chat on your website');
  if (signe) {
    return (
      <span data-testid="pastille-site" role="img" title={titre} aria-label={t('Site', 'Site')} className={`shrink-0 text-ink-500 ${className}`}>
        <Icone nom="planete" className="inline align-[-0.2em]" />
      </span>
    );
  }
  return (
    <span
      data-testid="pastille-site"
      title={titre}
      className={`shrink-0 whitespace-nowrap rounded-full bg-ink-100 px-1.5 py-px text-xs font-medium text-ink-500 ${className}`}
    >
      {t('Site', 'Site')}
    </span>
  );
}
