'use client';

import { useLocale, useT, type Langue } from '@/lib/i18n';
import { LANGUES, NOMS_LANGUES } from '@/lib/locale';
import { Drapeau } from '@/components/Drapeau';

/**
 * LA PREMIÈRE QUESTION DE LA FENÊTRE DE BIENVENUE (demande de Julien, 2026-12-22) : un drapeau par langue, chacun avec le nom de sa
 * langue écrit DANS cette langue, pour être reconnu quel que soit l'écran de départ. La langue déjà affichée est mise en
 * avant ; un clic change toute la console sur-le-champ.
 *
 * `enLigne` : la même question sur une ligne, en tête du tunnel du numéro (Julien, 2026-12-23 : « une redite par rapport à la
 * planète en haut, mais c'est bien de l'avoir »). Au téléphone, les drapeaux seuls, sur toute la
 * largeur et assez hauts pour le doigt.
 */
export function ChoixLangue({ onChoisir, enLigne = false }: { onChoisir?: (l: Langue) => void; enLigne?: boolean }) {
  const t = useT();
  const { langue, setLangue } = useLocale();
  if (enLigne) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5" role="group" aria-labelledby="choix-langue-titre" data-testid="choix-langue">
        <p id="choix-langue-titre" className="text-sm font-semibold text-ink-900">{t('Choisissez votre langue', 'Choose your language')}</p>
        <div className="flex flex-wrap gap-1 max-sm:grid max-sm:gap-1.5 max-sm:w-full max-sm:grid-cols-5">
          {LANGUES.map((l) => (
            <button key={l} type="button" lang={l} data-testid={`choix-langue-${l}`} aria-pressed={langue === l}
              onClick={() => { setLangue(l); onChoisir?.(l); }}
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm font-medium transition-colors duration-150 max-sm:h-10 max-sm:justify-center max-sm:px-0 ${langue === l ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-ink-200 bg-white text-ink-700 hover:border-ink-300 hover:bg-ink-50'}`}>
              <Drapeau langue={l} className="h-[14px] w-[21px]" />
              <span className="max-sm:sr-only">{NOMS_LANGUES[l]}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="px-6 pb-4 pt-5" role="group" aria-labelledby="choix-langue-titre" data-testid="choix-langue">
      <p id="choix-langue-titre" className="pe-8 text-sm font-semibold text-ink-900">{t('Choisissez votre langue', 'Choose your language')}</p>
      <div className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-5">
        {LANGUES.map((l) => (
          <button key={l} type="button" lang={l} data-testid={`choix-langue-${l}`} aria-pressed={langue === l}
            onClick={() => { setLangue(l); onChoisir?.(l); }}
            className={`flex flex-col items-center gap-1.5 rounded-controle border px-1 py-2 text-xs font-medium transition-colors duration-150 ${langue === l ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-700 hover:bg-ink-50'}`}>
            <Drapeau langue={l} className="h-5 w-[30px]" />
            {NOMS_LANGUES[l]}
          </button>
        ))}
      </div>
    </div>
  );
}
