'use client';

import type { Performance } from '@/lib/performance';
import { useLocale, useT } from '@/lib/i18n';
import { dateHeure } from '@/lib/day';

/**
 * Ce que Performance et Team performance montrent de la même façon : un grand chiffre dans sa carte, un compteur, et la
 * phrase qui dit comment les durées se comptent et depuis quand. Partagés pour que les deux écrans ne divergent pas.
 */
export function Chiffre({ testid, libelle, valeur, vide }: { testid: string; libelle: string; valeur: string; vide: boolean }) {
  return (
    <div className="rounded-carte border border-ink-200 bg-white p-5">
      <div className="text-xs font-medium text-ink-500">{libelle}</div>
      <div data-testid={testid} className={`mt-1.5 font-semibold tabular-nums ${vide ? 'text-base text-ink-400' : 'text-3xl tracking-tight text-ink-900'}`}>
        {valeur}
      </div>
    </div>
  );
}

/** À poser dans un `<dl>`. `vide` : une mesure inconnue, écrite « non disponible » et en retrait. */
export function Compteur({ testid, libelle, valeur, vide = false }: { testid: string; libelle: string; valeur: string; vide?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-ink-500">{libelle}</dt>
      <dd data-testid={testid} className={`font-semibold tabular-nums ${vide ? 'text-base text-ink-400' : 'text-xl text-ink-900'}`}>{valeur}</dd>
    </div>
  );
}

/** Comment on compte, et depuis quand : dit AVANT les chiffres, pas dans une infobulle. */
export function CommentOnCompte({ prefixe, mesure }: { prefixe: string; mesure: Pick<Performance, 'mode' | 'fuseau' | 'mesureDepuis'> }) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <div className="space-y-1 text-xs text-ink-500">
      <p data-testid={`${prefixe}-mode`}>
        {mesure.mode === 'ouvre'
          ? t(
            `Durées comptées en heures d’ouverture de votre espace (Paramètres, fuseau ${mesure.fuseau}) : les nuits, les week-ends et les jours fermés ne comptent pas.`,
            `Times are counted in your workspace’s opening hours (Settings, ${mesure.fuseau} time zone): nights, weekends and closed days do not count.`,
          )
          : t(
            'Votre espace n’a pas d’heures d’ouverture exploitables : les durées sont comptées en temps brut, nuits et week-ends compris.',
            'Your workspace has no usable opening hours: times are counted in raw time, nights and weekends included.',
          )}
      </p>
      <p data-testid={`${prefixe}-mesure-depuis`}>
        {mesure.mesureDepuis
          ? t(`Mesuré depuis le ${dateHeure(mesure.mesureDepuis, locale)}. Rien avant cette date n’est compté.`,
            `Measured since ${dateHeure(mesure.mesureDepuis, locale)}. Nothing before that date is counted.`)
          : t('Début de la mesure : non disponible.', 'Measurement start: not available.')}
      </p>
    </div>
  );
}
