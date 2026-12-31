'use client';

import type { ReactNode, Ref } from 'react';
import { useT } from '@/lib/i18n';
import { Bouton } from '@/components/Bouton';
import { Icone } from '@/components/Icone';

/**
 * L'ACCORDÉON D'UNE LIGNE D'AUTOMATION (Julien, 2026-12-31) : ce qu'une ligne ouvre (son scénario, la création de son
 * agent IA) se déplie juste sous elle, les lignes suivantes repoussées plus bas. Le scénario se dépliait sous la liste
 * entière, loin de sa ligne, avec un « Fermer » discret : on ne savait plus revenir aux autres automations.
 *
 * Le cadre se voit (bordure et bandeaux à la couleur de la marque) et se referme de deux endroits : un bouton plein dans
 * le bandeau du haut, qui reste collé sous l'en-tête de la console pendant qu'on défile dans un long scénario, et un
 * second en pied. Les identifiants de test dérivent de `prefixe` : `-cadre`, `-nom`, `-fermer`, `-fermer-pied`.
 *
 * ⚠️ Pas d'`overflow-hidden` sur le cadre : il en ferait le conteneur de défilement du bandeau, qui ne collerait plus.
 */
export function AccordeonDeLigne({ titre, prefixe, onFermer, refTitre, children }: {
  titre: ReactNode;
  prefixe: string;
  onFermer: () => void;
  /** Le titre, pour y descendre et y poser le focus une fois le contenu arrivé. */
  refTitre?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <div className="rounded-carte border-2 border-brand-500 bg-white" data-testid={`${prefixe}-cadre`}>
      <div className="sticky top-14 z-10 flex items-center justify-between gap-3 rounded-t-carte border-b border-brand-200 bg-brand-50 px-3 py-2">
        <h2 ref={refTitre} tabIndex={-1} className="min-w-0 scroll-mt-20 truncate text-base font-semibold text-ink-900 outline-none" data-testid={`${prefixe}-nom`}>
          {titre}
        </h2>
        <Bouton type="button" taille="petite" className="shrink-0" onClick={onFermer} data-testid={`${prefixe}-fermer`}>
          <Icone nom="fermer" taille="petite" />{t('Fermer', 'Close')}
        </Bouton>
      </div>
      <div className="p-3">{children}</div>
      <div className="flex justify-end rounded-b-carte border-t border-brand-200 bg-brand-50 px-3 py-2">
        <Bouton type="button" variante="secondaire" taille="petite" onClick={onFermer} data-testid={`${prefixe}-fermer-pied`}>
          {t('Fermer', 'Close')}
        </Bouton>
      </div>
    </div>
  );
}

/**
 * Le lien d'une ligne qui ouvre et referme son accordéon : le libellé dit le geste, le chevron se retourne, et
 * `aria-expanded` le dit aux lecteurs d'écran.
 */
export function LibelleDAccordeon({ ouvert, ouvrir, fermer }: { ouvert: boolean; ouvrir: string; fermer: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {ouvert ? fermer : ouvrir}
      <Icone nom="deplier" taille="petite" className={`transition-transform ${ouvert ? 'rotate-180' : ''}`} />
    </span>
  );
}
