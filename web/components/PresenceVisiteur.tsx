'use client';

import type { PresenceDuVisiteur } from '@/lib/api/inbox';
import { useT } from '@/lib/i18n';
import { partiDepuis } from '@/lib/presence-visiteur';

/** Un visiteur du site est-il encore là, et sur quelle page ? À côté de son nom, avant qu'on lui réponde. */
export function PresenceVisiteur({ presence, className = '' }: { presence: PresenceDuVisiteur; className?: string }) {
  const t = useT();
  return (
    <span data-testid="presence-visiteur" className={`inline-flex max-w-full items-center gap-1.5 text-xs text-ink-500 ${className}`}>
      <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${presence.enLigne ? 'bg-succes-500' : 'bg-ink-300'}`} />
      <span className="shrink-0">{presence.enLigne ? t('En ligne', 'Online') : partiDepuis(presence.vuIlYaS, t)}</span>
      {presence.page !== null && (
        <span className="min-w-0 max-w-xs truncate" title={presence.page}>
          {t('sur :', 'on:')} <span className="font-mono">{presence.page}</span>
        </span>
      )}
    </span>
  );
}

/** Au-dessus de la réponse : il est parti, il la lira quand même. */
export function VisiteurParti({ presence }: { presence: PresenceDuVisiteur }) {
  const t = useT();
  const parti = partiDepuis(presence.vuIlYaS, t);
  return (
    <p data-testid="visiteur-parti" className="order-first basis-full text-xs text-ink-500">
      {t(`${parti} : il lira votre réponse à son retour.`, `${parti}: they will read your reply when they come back.`)}
    </p>
  );
}
