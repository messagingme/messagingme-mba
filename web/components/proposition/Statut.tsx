'use client';

import type { StatutDevis, StatutProposition } from '@/lib/api/propositions';
import { useT } from '@/lib/i18n';

export function Statut({ statut }: { statut: StatutProposition }) {
  const t = useT();
  const [nom, couleurs] = {
    brouillon: [t('Brouillon', 'Draft'), 'bg-ink-100 text-ink-700'],
    en_ligne: [t('En ligne', 'Online'), 'bg-succes-50 text-succes-700'],
    archivee: [t('Archivée', 'Archived'), 'bg-ink-100 text-ink-500'],
  }[statut] as [string, string];
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium ${couleurs}`} data-testid="proposition-statut">{nom}</span>;
}

/** L'état d'un devis, au masculin et sans majuscule : il se lit au milieu d'une phrase. */
export function useNomDuDevis(): (statut: StatutDevis) => string {
  const t = useT();
  return (statut) => ({
    en_attente: t('en attente', 'pending'),
    accepte: t('accepté', 'accepted'),
    facture: t('facturé', 'invoiced'),
    refuse: t('refusé', 'declined'),
    expire: t('expiré', 'expired'),
    archive: t('archivé', 'archived'),
    supprime: t('supprimé de Pennylane', 'deleted from Pennylane'),
  })[statut];
}
