'use client';

import { useEffect, useRef } from 'react';
import { Icone } from '@/components/Icone';
import { amenerALEcran } from '@/lib/amener-a-l-ecran';
import { useT } from '@/lib/i18n';

/** Le libellé du bouton pendant la validation, partagé par les écrans qui ouvrent la fenêtre de Meta. */
export const VALIDATION_BOUTON = { fr: 'Validation de la connexion…', en: 'Validating the connection…' } as const;

/**
 * La fenêtre de Meta fermée sur un succès, le serveur finit la connexion : jusqu'à une demi-minute sans rien à l'écran
 * jusque-là (essai 263, Julien, 2026-11-16). Un encadré le dit tant que dure la validation. Plein, en grand et amené au
 * milieu de l'écran (Julien, 2026-12-29 : « le message en bleu se voit à peine ») : à ce moment, il n'y a que lui à lire.
 */
export function ValidationConnexion({ visible }: { visible: boolean }) {
  const t = useT();
  const cadre = useRef<HTMLDivElement>(null);
  useEffect(() => { if (visible) amenerALEcran(cadre.current, 'center'); }, [visible]);
  if (!visible) return null;
  return (
    <div ref={cadre} data-testid="validation-connexion" role="status" className="mt-6 rounded-carte bg-brand-600 px-6 py-8 text-center text-white">
      <Icone nom="attente" taille="grande" className="mx-auto h-12 w-12 motion-safe:animate-spin [animation-duration:2s]" />
      <p className="mt-4 text-balance text-xl font-bold leading-tight sm:text-2xl">
        {/* L'espace insécable, posé au rendu (la phrase est la clé des traductions) : au téléphone, « : » ouvrait une ligne. */}
        {t('Meta a accepté votre numéro : nous finalisons la connexion.', 'Meta accepted your number: we are finishing the connection.').replace(' :', '\u00a0:')}
      </p>
      <p className="mt-2 text-base">
        {t('Cela peut prendre jusqu’à une minute. Gardez cette page ouverte.', 'This can take up to a minute. Keep this page open.')}
      </p>
    </div>
  );
}
