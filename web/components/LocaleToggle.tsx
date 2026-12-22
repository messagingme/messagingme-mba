'use client';

import { useRef, useState } from 'react';
import { useLocale, useT, type Langue } from '@/lib/i18n';
import { LANGUES, NOMS_LANGUES } from '@/lib/locale';
import { useFermerDehors } from '@/lib/use-fermer-dehors';
import { Drapeau } from '@/components/Drapeau';
import { Icone } from '@/components/Icone';

/**
 * LA PLANÈTE DES LANGUES (demande de Julien, 2026-12-22) : la même que sur la vitrine, un rond au trait qui ouvre la liste
 * « drapeau + nom », la langue courante cochée. Dans l'en-tête de la console, juste à gauche du logo ; en haut à droite
 * des pages sans session (connexion, inscription, invitation), d'où `cote`.
 */
export function LocaleToggle({ cote = 'droite', onChoisir }: { cote?: 'gauche' | 'droite'; onChoisir?: (l: Langue) => void }) {
  const t = useT();
  const { langue, setLangue } = useLocale();
  const [ouvert, setOuvert] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useFermerDehors(ref, ouvert, () => setOuvert(false));
  const nom = t(`Langue : ${NOMS_LANGUES[langue]}`, `Language: ${NOMS_LANGUES[langue]}`);
  return (
    <div className="relative shrink-0" ref={ref}>
      <button type="button" onClick={() => setOuvert((o) => !o)} data-testid="langue-console"
        aria-haspopup="menu" aria-expanded={ouvert} aria-label={nom} title={nom}
        className={`flex h-8 w-8 items-center justify-center rounded-full border border-ink-200 bg-white transition-colors duration-150 hover:bg-ink-50 hover:text-ink-900 ${ouvert ? 'text-ink-900' : 'text-ink-500'}`}>
        <Icone nom="planete" taille="nav" />
      </button>
      {ouvert && (
        <div role="menu" className={`absolute top-full z-40 mt-2 w-44 rounded-carte border border-ink-200 bg-white p-1 shadow-mm-md ${cote === 'gauche' ? 'left-0' : 'right-0'}`}>
          {LANGUES.map((l) => (
            <button key={l} type="button" role="menuitemradio" aria-checked={langue === l} lang={l} data-testid={`langue-console-${l}`}
              onClick={() => { setLangue(l); setOuvert(false); onChoisir?.(l); }}
              className={`flex w-full items-center gap-2.5 rounded-controle px-2.5 py-2 text-left text-sm text-ink-900 transition-colors duration-150 hover:bg-brand-50 ${langue === l ? 'font-semibold' : ''}`}>
              <Drapeau langue={l} className="h-[15px] w-[22px]" />
              {NOMS_LANGUES[l]}
              {langue === l && <Icone nom="valide" taille="petite" className="ml-auto text-brand-600" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
