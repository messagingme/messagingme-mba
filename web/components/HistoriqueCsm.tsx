'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useT } from '@/lib/i18n';
import { dateHeure } from '@/lib/day';
import { inputCls } from '@/lib/ui';
import { ApiError } from '@/lib/http';
import { historiqueCsm, type ElementHistoriqueCsm } from '@/lib/api-csm';

/**
 * L'HISTORIQUE DES SÉANCES DU CSM, DANS LE PANNEAU (plan `docs/superpowers/plans/2026-12-21-csm-historique.md`) : la liste
 * des séances de l'admin (30 jours sans activité, puis effacées), et la recherche dedans, faite par le serveur sur le texte
 * affiché, sans accent ni casse. Un clic rend la séance choisie au panneau, qui la rouvre.
 */

/** La pause de frappe avant de chercher : une requête par mot tapé, pas par lettre. */
const PAUSE_DE_FRAPPE_MS = 300;

export function HistoriqueCsm({ tenantId, onChoisir, onRetour }: {
  tenantId: string;
  onChoisir: (e: ElementHistoriqueCsm) => void;
  onRetour: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [q, setQ] = useState('');
  const [elements, setElements] = useState<ElementHistoriqueCsm[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  // Seule la réponse de la dernière recherche s'affiche : une réponse lente d'avant ne la recouvre pas.
  const derniere = useRef(0);

  useEffect(() => {
    const n = ++derniere.current;
    const cherche = q.trim();
    const minuterie = setTimeout(() => {
      historiqueCsm(tenantId, cherche)
        .then((r) => {
          if (n !== derniere.current) return;
          setElements(r.seances);
          setErreur(null);
        })
        .catch((err: unknown) => {
          if (n !== derniere.current) return;
          // Une route absente (la console publiée avant l'API) le dit, sans parler d'une panne ; un 503 passager invite à
          // réessayer.
          const absente = err instanceof ApiError && err.status === 404;
          setErreur(absente
            ? t('L’historique n’est pas encore disponible.', 'The history is not available yet.')
            : t('Historique illisible : réessayez dans un instant.', 'History unavailable: try again in a moment.'));
        });
    }, cherche === '' ? 0 : PAUSE_DE_FRAPPE_MS);
    return () => clearTimeout(minuterie);
  }, [tenantId, q, t]);

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="csm-historique-liste">
      <div className="space-y-2 border-b border-ink-200 px-4 py-3">
        <button type="button" onClick={onRetour} className="text-xs font-medium text-brand-700 hover:text-brand-800" data-testid="csm-historique-retour">
          {t('Revenir à la séance', 'Back to the session')}
        </button>
        <input
          type="search"
          value={q}
          onChange={(ev) => setQ(ev.target.value)}
          maxLength={200}
          placeholder={t('Rechercher dans vos séances', 'Search your sessions')}
          aria-label={t('Rechercher dans vos séances', 'Search your sessions')}
          className={inputCls}
          data-testid="csm-historique-recherche"
          autoFocus
        />
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 py-2 text-sm">
        {erreur && <p className="px-2 text-danger-700" data-testid="csm-historique-erreur">{erreur}</p>}
        {!erreur && elements !== null && elements.length === 0 && (
          <p className="px-2 text-ink-500" data-testid="csm-historique-vide">
            {q.trim() === ''
              ? t('Aucune séance pour l’instant. Une séance sans activité est effacée au bout de 30 jours.',
                'No session yet. A session without activity is deleted after 30 days.')
              : t(`Aucune séance ne contient « ${q.trim()} ».`, `No session contains “${q.trim()}”.`)}
          </p>
        )}
        {!erreur && (elements ?? []).map((e) => (
          <button
            key={e.id}
            type="button"
            onClick={() => onChoisir(e)}
            className="block w-full rounded-carte px-2 py-2 text-left hover:bg-ink-50"
            data-testid="csm-historique-element"
          >
            <span className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate font-medium text-ink-900">{e.titre || t('Séance sans titre', 'Untitled session')}</span>
              {e.ouverte && <span className="shrink-0 text-xs text-brand-700">{t('en cours', 'current')}</span>}
            </span>
            <span className="block text-xs text-ink-500">{dateHeure(e.maj_le, locale)}</span>
            {e.extrait && (
              <span className="mt-0.5 block text-xs text-ink-700" data-testid="csm-historique-extrait">
                {e.extrait.avant}<strong className="text-ink-900">{e.extrait.trouve}</strong>{e.extrait.apres}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
