'use client';

import { useState } from 'react';
import { basculerVers } from '@/lib/basculer';
import { clientOuvert, revenueALAgence } from '@/lib/espace-agence';
import { useT } from '@/lib/i18n';
import type { VueOffre } from '@/lib/offre';
import type { Session } from '@/lib/session';

/**
 * LE RETOUR À SES CLIENTS, sur toutes les pages de la console qu'une agence a ouverte : celle d'un client où elle vient d'entrer,
 * ou celle de son propre WhatsApp. Le client, lui, ne le voit jamais : rien n'est retenu dans son navigateur.
 */
export function BandeauAgence({ session, vue }: { session: Session; vue: VueOffre | null | undefined }) {
  const t = useT();
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const client = clientOuvert(session.tenantId);
  const chezElle = client === null && vue?.agence?.role === 'agence' && session.role === 'admin' && !session.observation;
  if (client === null && !chezElle) return null;

  async function revenir(): Promise<void> {
    if (client === null) { revenueALAgence(); window.location.assign('/clients'); return; }
    setEnCours(true);
    setErreur(null);
    try {
      await basculerVers(session.tenantId, client.agence, '/clients');
    } catch (err) {
      setErreur(err instanceof Error ? err.message : t('Changement d’espace impossible.', 'Could not switch workspace.'));
      setEnCours(false);
    }
  }

  return (
    <div className="shrink-0 border-b border-brand-200 bg-brand-50 px-4 py-2 sm:px-6" data-testid="bandeau-agence">
      <div className="mx-auto flex w-full max-w-liste flex-wrap items-center gap-3 text-sm text-brand-700">
        <span>
          {client ? t(`Vous êtes dans l’espace de ${client.nom}.`, `You are in the workspace of ${client.nom}.`)
            : t('Vous êtes dans le WhatsApp de votre agence.', 'You are in your agency’s own WhatsApp.')}
          {erreur && <span className="ml-2 text-danger-700" role="alert">{erreur}</span>}
        </span>
        <button type="button" onClick={() => { void revenir(); }} disabled={enCours} data-testid="bandeau-agence-retour"
          className="ml-auto rounded-controle bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-brand-700 disabled:opacity-60">
          {t('Revenir à mes clients', 'Back to my clients')}
        </button>
      </div>
    </div>
  );
}
