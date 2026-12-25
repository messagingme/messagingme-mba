'use client';

import { Bouton } from '@/components/Bouton';
import { BoutonPdf } from '@/components/BoutonPdf';
import { downloadCsv, toCsv } from '@/lib/csv';
import { dateHeure, dateLongue } from '@/lib/day';
import { phraseHistorique, sommeHistorique } from '@/lib/historique-agence';
import { useLocale, useT } from '@/lib/i18n';
import type { LigneHistoriqueAgence } from '@/lib/partage/historique-agence';
import { cardCls } from '@/lib/ui';

/**
 * L'HISTORIQUE DU COMPTE D'UNE AGENCE : clients ajoutés, formules, numéros, recharges, mois débités. Ses lignes sont celles que la recherche
 * de « Vos coûts » garde (`CoutsAgence`), et ce qui est à l'écran est ce qui part en CSV et en PDF.
 */
export function HistoriqueAgence({ lignes, tronque, recherche, cherche, suffixe, euros }: {
  lignes: readonly LigneHistoriqueAgence[]; tronque: boolean; recherche: string; cherche: boolean; suffixe: string; euros: (centimes: number) => string;
}) {
  const t = useT();
  const { locale } = useLocale();
  const nom = (c: LigneHistoriqueAgence['client']): string => (c === null ? '' : c.nom ?? t('Ancien client', 'Former client'));
  const phrase = (l: LigneHistoriqueAgence): string => phraseHistorique(l, { t, euros, jour: (iso) => dateLongue(iso, locale) });
  const entetes = { quand: t('Date', 'Date'), quoi: t('Ce qui s’est passé', 'What happened'), client: t('Client', 'Client'), somme: t('Montant HT', 'Amount excl. VAT'), par: t('Par', 'By') };

  function exporter(): void {
    const corps = lignes.map((l) => [l.at, phrase(l), nom(l.client), sommeHistorique(l)?.toFixed(2) ?? '', l.par ?? '']);
    downloadCsv(`${t('historique-agence', 'agency-history')}${suffixe}.csv`, toCsv([entetes.quand, entetes.quoi, entetes.client, `${entetes.somme} (EUR)`, entetes.par], corps));
  }

  return (
    <section id="historique-agence" className={cardCls} data-testid="agence-historique">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="text-base font-semibold text-ink-900">{t('Historique du compte', 'Account history')}</h2>
          <p className="mt-1 text-sm text-ink-500 print:hidden">
            {t('Clients ajoutés, formules, numéros, recharges, mois débités : tout ce qui s’est passé, gardé deux ans. Même période et même recherche que vos coûts.', 'Clients added, plans, numbers, top-ups, months charged: everything that happened, kept for two years. Same period and same search as your costs.')}
          </p>
          <p className="mt-1 text-sm text-ink-700">{recherche}</p>
        </div>
        <div className="sans-impression flex gap-2">
          <Bouton variante="secondaire" taille="petite" onClick={exporter} disabled={lignes.length === 0 || tronque} data-testid="historique-csv">CSV</Bouton>
          {lignes.length > 0 && !tronque && <BoutonPdf zone="historique-agence" />}
        </div>
      </div>
      {tronque && <p className="mt-3 text-sm text-alerte-700" data-testid="historique-tronque">{t('Il y a plus de lignes que l’écran n’en montre : choisissez une période plus courte pour l’exporter.', 'There are more lines than the screen shows: choose a shorter period to export it.')}</p>}
      {lignes.length === 0 ? (
        <p className="mt-3 text-sm text-ink-500" data-testid="historique-vide">
          {cherche ? t('Rien ne correspond à votre recherche sur cette période.', 'Nothing matches your search in this period.') : t('Rien sur cette période.', 'Nothing in this period.')}
        </p>
      ) : (
        <div className="mt-3 max-h-96 overflow-auto print:max-h-none print:overflow-visible">
          <table className="w-full text-left text-sm" data-testid="historique-lignes">
            <thead className="text-xs text-ink-500">
              <tr>
                <th className="py-2 pr-4 font-medium">{entetes.quand}</th>
                <th className="py-2 pr-4 font-medium">{entetes.quoi}</th>
                <th className="py-2 pr-4 font-medium">{entetes.client}</th>
                <th className="py-2 pr-4 text-right font-medium">{entetes.somme}</th>
                <th className="py-2 font-medium">{entetes.par}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100 border-t border-ink-100 align-top">
              {lignes.map((l) => {
                const somme = sommeHistorique(l);
                return (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap py-2 pr-4 tabular-nums text-ink-500">{dateHeure(l.at, locale)}</td>
                    <td className="py-2 pr-4 text-ink-900">{phrase(l)}</td>
                    <td className="py-2 pr-4 text-ink-700">{nom(l.client)}</td>
                    <td className="whitespace-nowrap py-2 pr-4 text-right tabular-nums text-ink-900">{somme === null ? '' : euros(Math.round(somme * 100))}</td>
                    <td className="py-2 text-ink-500">{l.par ?? ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
