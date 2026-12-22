'use client';

import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { cardCls, inputCls } from '@/lib/ui';
import { Bouton } from '@/components/Bouton';
import { Mascotte, type EtatMascotte } from '@/components/Mascotte';

/** Le nom interne d'un agent, borné comme la route (`MAX_LABEL_AGENT`, `src/agent/gestion.ts`). */
const NOM_MAX = 120;

/** Une bulle de l'assistant, à gauche. */
export function Question({ children }: { children: ReactNode }) {
  return <div className="max-w-[85%] self-start rounded-carte rounded-bl-none bg-ink-50 px-4 py-3 text-sm text-ink-900">{children}</div>;
}

/** Une réponse déjà donnée, à droite. */
export function Reponse({ children }: { children: ReactNode }) {
  return <div className="max-w-[85%] self-end rounded-carte bg-brand-600 px-4 py-2 text-sm text-white">{children}</div>;
}

/** Le cadre de la création d'un agent IA, le même que l'on parte de « Simple » ou de « Toutes les options ». */
export function CadreDialogue({ testid, etat, titre, sousTitre, occupe, onQuitter, children }: {
  testid: string; etat: EtatMascotte; titre: string; sousTitre: string; occupe: boolean;
  /** Absent : plus rien à quitter (le parcours est fini). */
  onQuitter?: () => void;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <div className={`${cardCls} flex flex-col gap-0 overflow-hidden p-0`} data-testid={testid}>
      <div className="flex items-center justify-between gap-3 border-b border-ink-200 px-4 py-3">
        <div className="flex items-center gap-3">
          <Mascotte etat={etat} taille={80} suitLeCurseur />
          <div>
            <p className="text-sm font-medium text-ink-900">{titre}</p>
            <p className="text-xs text-ink-500">{sousTitre}</p>
          </div>
        </div>
        {onQuitter && (
          <Bouton variante="discret" taille="petite" data-testid="simple-quitter" onClick={onQuitter} disabled={occupe}>
            {t('Quitter', 'Leave')}
          </Bouton>
        )}
      </div>
      <div className="flex flex-col gap-3 px-4 py-4">{children}</div>
    </div>
  );
}

/**
 * LA PREMIÈRE QUESTION, LA MÊME DES DEUX CÔTÉS (Julien, 2026-12-22) : le nom ne se demande plus sur la carte « Toutes les
 * options », où il la faisait paraître plus compliquée que « Simple ».
 */
export function QuestionNom({ numero, valeur, onChange, onValider, occupe }: {
  numero?: number; valeur: string; onChange: (v: string) => void; onValider: () => void; occupe: boolean;
}) {
  const t = useT();
  const pret = valeur.trim() !== '' && !occupe;
  const titre = t('Nommez cet agent IA', 'Name this AI agent');
  return (
    <>
      <Question>
        <p className="font-medium">{numero === undefined ? titre : `${numero}. ${titre}`}</p>
        <p className="mt-1 text-ink-700">{t('Un nom pour vous, qui le distingue dans votre liste. Vos clients ne le verront pas.', 'A name for you, to tell it apart in your list. Your customers will not see it.')}</p>
      </Question>
      <div className="flex flex-wrap items-center gap-2 self-stretch">
        <input
          data-testid="agent-nouveau-label" aria-label={titre} autoFocus maxLength={NOM_MAX}
          className={`${inputCls} max-w-sm`} value={valeur} disabled={occupe}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && pret) onValider(); }}
          placeholder={t('Par exemple « Conseiller boutique »', 'For example “Store advisor”')}
        />
        <Bouton data-testid="agent-creer" enCours={occupe} disabled={!pret} onClick={onValider}>{t('Continuer', 'Continue')}</Bouton>
      </div>
    </>
  );
}
