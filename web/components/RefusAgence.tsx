'use client';

import Link from 'next/link';
import { MbaNotice } from '@/components/MbaNotice';
import { manqueDeCredit } from '@/lib/api/agence';
import { eurosCentimes } from '@/lib/format';
import { erreurDeChargement } from '@/lib/http';
import { useLocale, useT } from '@/lib/i18n';

/** Un geste d'agence refusé. Faute de crédit, l'écran dit combien il manque et mène à la recharge ; sinon, la phrase du serveur. */
export function RefusAgence({ erreur, testid }: { erreur: unknown; testid: string }) {
  const t = useT();
  const { locale } = useLocale();
  if (erreur === null || erreur === undefined) return null;
  const manque = manqueDeCredit(erreur);
  if (manque === null) return <MbaNotice kind="error" testid={testid}>{erreurDeChargement(erreur, t)}</MbaNotice>;
  const somme = eurosCentimes(manque, locale);
  return (
    <MbaNotice kind="error" testid={testid}>
      {t(`Il manque ${somme} de crédit pour ce choix.`, `You need ${somme} more credit for this choice.`)}
      <Link href="/agence#credit" className="ml-1 font-medium underline">{t('Recharger mon crédit', 'Top up my credit')}</Link>
    </MbaNotice>
  );
}
