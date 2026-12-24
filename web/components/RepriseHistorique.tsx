'use client';

import Link from 'next/link';
import type { EtatHistorique } from '@/lib/api';
import { useT } from '@/lib/i18n';

/**
 * OÙ EN EST LA REPRISE DES ANCIENNES CONVERSATIONS WHATSAPP (plan 2026-12-24-import-historique-whatsapp-lot-2), en une
 * ligne, sous l'état du numéro : l'Accueil et « Connecter WhatsApp ». Rien quand elle n'a pas été demandée.
 */
export function RepriseHistorique({ etat }: { etat: EtatHistorique | null | undefined }) {
  const t = useT();
  if (!etat) return null;
  const n = etat.conversations;
  const texte = etat.etat === 'en_cours'
    ? t('Reprise de vos conversations WhatsApp en cours : Meta les envoie petit à petit, parfois sur plusieurs heures.', 'Your WhatsApp conversations are being brought in: Meta sends them bit by bit, sometimes over several hours.')
    : etat.etat === 'refusee'
      ? t('Vos anciennes conversations n’ont pas été reprises : le partage a été refusé sur le téléphone.', 'Your past conversations were not brought in: sharing was declined on the phone.')
      : etat.etat === 'echouee'
        ? t('Vos anciennes conversations n’ont pas été reprises : Meta ne les a pas envoyées.', 'Your past conversations were not brought in: Meta did not send them.')
        : n === 0
          ? t('Aucune conversation récente à reprendre dans WhatsApp.', 'No recent WhatsApp conversation to bring in.')
          : t(`${n} conversation${n > 1 ? 's' : ''} reprise${n > 1 ? 's' : ''} de WhatsApp.`, `${n} conversation${n > 1 ? 's' : ''} brought in from WhatsApp.`);
  const reste = etat.etat === 'finie' ? etat.horsPlace : 0;
  return (
    <p data-testid="reprise-historique" data-etat={etat.etat} className="mt-2 text-xs text-ink-700">
      {texte}
      {reste > 0 && (
        <>
          {' '}
          {t(`${reste} autre${reste > 1 ? 's' : ''} n’${reste > 1 ? 'ont' : 'a'} pas eu de place dans votre formule.`, `${reste} more did not fit in your plan.`)}{' '}
          <Link href="/offre" className="font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700">{t('Voir les offres', 'See the plans')}</Link>
        </>
      )}
    </p>
  );
}
