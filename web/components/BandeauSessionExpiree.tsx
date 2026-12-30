'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SESSION_EXPIRED_EVENT } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { connexionPuisIci } from '@/lib/lien-espace';

/**
 * Session tombée, apprise par l'événement émis au premier 401 (`lib/http.ts`). Un message rouge dans un coin d'écran ne suffisait
 * pas : le reste de l'interface restait actif et rien ne disait comment revenir. « Reconnecter » ramène à la même page, dans le même `espace`.
 */
export function BandeauSessionExpiree({ espace }: { espace: string }) {
  const t = useT();
  const router = useRouter();
  const [tombee, setTombee] = useState(false);
  useEffect(() => {
    const dire = (): void => setTombee(true);
    window.addEventListener(SESSION_EXPIRED_EVENT, dire);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, dire);
  }, []);
  if (!tombee) return null;
  return (
    // Au téléphone, collé sous l'entête et au-dessus d'une conversation plein écran, qui le cacherait.
    <div className="shrink-0 border-b border-danger-200 bg-danger-50 px-4 py-2 max-lg:sticky max-lg:top-14 max-lg:z-[33] sm:px-6" data-testid="session-expiree">
      <div className="mx-auto flex w-full max-w-liste flex-wrap items-center gap-3 text-sm text-danger-700">
        <span>{t('Votre session a expiré. Reconnectez-vous pour continuer : rien n’est perdu, mais vos actions ne sont plus enregistrées.', 'Your session has expired. Sign in again to continue: nothing is lost, but your actions are no longer being saved.')}</span>
        <button
          type="button"
          onClick={() => router.replace(connexionPuisIci(espace))}
          data-testid="session-expiree-reconnecter"
          className="ml-auto rounded-controle bg-danger-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-danger-700"
        >
          {t('Reconnecter', 'Sign in again')}
        </button>
      </div>
    </div>
  );
}
