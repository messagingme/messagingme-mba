'use client';

import { Bouton } from '@/components/Bouton';
import { libelleCredit } from '@/components/OngletCreditIA';
import type { LigneCredit } from '@/lib/api-credit';
import { downloadCsv, toCsv } from '@/lib/csv';
import { useT } from '@/lib/i18n';
import { cardCls } from '@/lib/ui';

const RAISONS = new Set(['client', 'conso', 'traduction']);

/** CE QUE L'IA A PRIS SUR LE CRÉDIT DE L'AGENCE : une ligne par client et par mois, et son propre espace jour par jour. Rien : rien à l'écran. */
export function IaDesClients({ mouvements, euros }: { mouvements: readonly LigneCredit[]; euros: (centimes: number) => string }) {
  const t = useT();
  const lignes = mouvements.filter((m) => RAISONS.has(m.raison));
  if (lignes.length === 0) return null;
  const exporter = (): void => downloadCsv(`${t('ia-agence', 'agency-ai')}.csv`,
    toCsv([t('IA', 'AI'), t('Montant HT (EUR)', 'Amount excl. VAT (EUR)')], lignes.map((m) => [libelleCredit(m, t), (-m.deltaMicroEur / 1_000_000).toFixed(2)])));
  return (
    <section className={cardCls} data-testid="agence-ia">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink-900">{t('Ce que l’IA a consommé', 'What AI has used')}</h2>
          <p className="mt-1 text-sm text-ink-500">{t('Débité de votre crédit au fil des réponses, au tarif de la formule de chaque client.', 'Taken from your credit answer by answer, at the rate of each client’s plan.')}</p>
        </div>
        <Bouton variante="secondaire" taille="petite" onClick={exporter} data-testid="ia-csv">CSV</Bouton>
      </div>
      <ul className="mt-3 divide-y divide-ink-100">
        {lignes.map((m) => (
          <li key={m.id} className="flex justify-between gap-3 py-2 text-sm text-ink-900" data-testid="agence-ia-ligne">
            <span>{libelleCredit(m, t)}</span><span className="tabular-nums">{euros(Math.round(-m.deltaMicroEur / 10_000))}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
