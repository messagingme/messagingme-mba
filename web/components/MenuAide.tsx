'use client';

import { useRef, useState } from 'react';
import { useLocale, useT } from '@/lib/i18n';
import { useChezNous, useMarque } from '@/lib/marque-contexte';
import { pageCommentFaire } from '@/lib/comment-faire';
import { useFermerDehors } from '@/lib/use-fermer-dehors';
import { Icone } from '@/components/Icone';

const LIGNE = 'flex w-full items-center gap-2.5 rounded-controle px-2.5 py-2 text-left text-sm text-ink-900 transition-colors duration-150 hover:bg-brand-50';

/**
 * « AIDE », UN SEUL BOUTON DANS LA BARRE DU HAUT (demande de Julien, 2026-12-23). « Comment faire » et « Me faire
 * accompagner » y tenaient chacun leur place ; il ouvre maintenant les deux :
 * - « Guide et mode d'emploi » : la page du centre d'aide de l'écran courant, dans un nouvel onglet, ou l'accueil du
 *   centre sur un écran qui n'a pas la sienne. L'entrée est donc toujours là ;
 * - « Me faire accompagner » : le panneau du CSM, pour qui y a droit (`csm` à `null` sinon). Ouvert, il est coché, et le
 *   même geste le ferme ;
 * - « Poser une question » : la bulle d'aide, sur les seuls écrans où elle ne flotte pas en bas à droite (`onQuestion`).
 */
export function MenuAide({ ecran, csm, onCsm, onQuestion }: { ecran: string; csm: boolean | null; onCsm: () => void; onQuestion: (() => void) | null }) {
  const { locale } = useLocale();
  const t = useT();
  // Notre centre d'aide porte notre nom : chez une agence, c'est sa page à elle qui s'ouvre, si elle en a une.
  const chezNous = useChezNous();
  const lienAgence = useMarque().marque?.lienAide ?? null;
  const [ouvert, setOuvert] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useFermerDehors(ref, ouvert, () => setOuvert(false));
  const guide = chezNous ? pageCommentFaire(ecran, locale) ?? t('https://app.messagingme.fr/aide/', 'https://app.messagingme.fr/en/help/') : lienAgence;
  if (guide === null && csm === null && !onQuestion) return null; // le menu n'aurait plus aucune ligne
  return (
    <div className="relative shrink-0" ref={ref}>
      <button type="button" onClick={() => setOuvert((o) => !o)} data-testid="menu-aide" data-visite={onQuestion ? 'aide' : undefined}
        aria-haspopup="menu" aria-expanded={ouvert} aria-label={t('Aide', 'Help')} title={t('Aide', 'Help')}
        className={`flex h-9 items-center gap-1.5 rounded-controle px-2 text-sm font-medium transition-colors duration-150 ${
          ouvert || csm ? 'bg-brand-50 text-brand-700' : 'text-ink-500 hover:bg-ink-100 hover:text-ink-900'}`}>
        <Icone nom="bouee" taille="nav" />
        <span className="hidden md:inline">{t('Aide', 'Help')}</span>
        <Icone nom="deplier" taille="petite" className={`hidden transition-transform duration-150 md:block ${ouvert ? 'rotate-180' : ''}`} />
      </button>
      {ouvert && (
        // Au téléphone, décalé vers la droite, au-delà de la planète : aligné sur le bouton, il sortait par la gauche à 360 px.
        <div role="menu" className="absolute -right-16 top-full z-40 mt-2 w-64 rounded-carte border border-ink-200 bg-white p-1 shadow-mm-md sm:right-0">
          {guide !== null && <a role="menuitem" href={guide} target="_blank" rel="noopener" onClick={() => setOuvert(false)} data-testid="aide-guide"
            aria-label={t('Guide et mode d’emploi (nouvel onglet)', 'Guide and how-tos (opens in a new tab)')} className={LIGNE}>
            <Icone nom="connaissance" taille="nav" className="text-ink-500" />
            {t('Guide et mode d’emploi', 'Guide and how-tos')}
          </a>}
          {csm !== null && (
            <button type="button" role="menuitemcheckbox" aria-checked={csm} onClick={() => { setOuvert(false); onCsm(); }} data-testid="bouton-csm" className={LIGNE}>
              <Icone nom="ia" taille="nav" className="text-ink-500" />
              {t('Me faire accompagner', 'Get guided')}
              {csm && <Icone nom="valide" taille="petite" className="ml-auto text-brand-600" />}
            </button>
          )}
          {onQuestion && (
            <button type="button" role="menuitem" onClick={() => { setOuvert(false); onQuestion(); }} data-testid="aide-question-menu" className={LIGNE}>
              <Icone nom="aide" taille="nav" className="text-ink-500" />
              {t('Poser une question', 'Ask a question')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
