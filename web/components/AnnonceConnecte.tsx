'use client';

import { useEffect, useRef } from 'react';
import { amenerALEcran } from '@/lib/amener-a-l-ecran';
import { useT } from '@/lib/i18n';

/** Le cadre de l'encadré qui porte l'annonce : la console y ajoute le numéro et ses gestes, `/brancher` le retour vers l'IA. */
export const CADRE_CONNECTE = 'mt-6 rounded-carte border-2 border-succes-500 bg-succes-50 px-6 py-8 text-center';

/**
 * LE NUMÉRO EST CONNECTÉ, ET ÇA SE FÊTE (Julien, 2026-12-29 : « en plus gros, avec genre emoji, fiesta ») : la fin du tunnel,
 * la même sur `/connecter-whatsapp` et `/brancher`. Amenée à l'écran, parce que le parcours qu'elle remplace était plus
 * long : la personne était plus bas dans la page.
 */
export function AnnonceConnecte() {
  const t = useT();
  const bloc = useRef<HTMLDivElement>(null);
  useEffect(() => { amenerALEcran(bloc.current, 'center'); }, []);
  return (
    <div ref={bloc}>
      <div aria-hidden="true" className="emoji-fete text-6xl leading-none sm:text-7xl">🎉</div>
      <p className="mt-4 text-balance text-2xl font-bold leading-tight tracking-tight text-ink-900 sm:text-3xl">
        {t('Votre numéro WhatsApp est connecté', 'Your WhatsApp number is connected')}
      </p>
    </div>
  );
}
