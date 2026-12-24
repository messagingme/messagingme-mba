'use client';

import { useEffect, useState } from 'react';
import { Bouton } from '@/components/Bouton';
import { BoutonPdf } from '@/components/BoutonPdf';
import { Squelette } from '@/components/Squelette';
import { lireHistoriqueAgence } from '@/lib/api/agence';
import { downloadCsv, toCsv } from '@/lib/csv';
import { dateHeure, dayLabel } from '@/lib/day';
import { phraseHistorique, sommeHistorique } from '@/lib/historique-agence';
import { ApiError, erreurDeChargement } from '@/lib/http';
import { useLocale, useT } from '@/lib/i18n';
import { bornesDePeriode, lireToutLeJournal } from '@/lib/journal';
import type { LigneHistoriqueAgence } from '@/lib/partage/historique-agence';
import { cardCls, inputCls } from '@/lib/ui';

/** Au plus 2 000 lignes à l'écran : au-delà, l'écran demande une période plus courte plutôt que d'exporter un historique coupé. */
const PAGES = 4;

/**
 * L'HISTORIQUE DU COMPTE D'UNE AGENCE : clients ajoutés, formules, numéros, paiements, Crédit IA. Ce qui est à l'écran est ce qui
 * part en CSV et en PDF : la période et le client choisis, en entier.
 */
export function HistoriqueAgence({ tenantId, euros }: { tenantId: string; euros: (centimes: number) => string }) {
  const t = useT();
  const { locale } = useLocale();
  const [periode, setPeriode] = useState({ du: '', au: '' });
  const [client, setClient] = useState('');
  const [lignes, setLignes] = useState<LigneHistoriqueAgence[] | null>(null);
  const [tronque, setTronque] = useState(false);
  const [absent, setAbsent] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    // Une période qui se lit, ou qui ne se lit pas : jamais les lignes de la précédente, qui s'exporteraient sous le nom de la nouvelle.
    setLignes(null);
    setTronque(false);
    const bornes = bornesDePeriode(periode.du, periode.au);
    if (bornes === null) {
      setErreur(t('Période illisible : la date de fin doit suivre la date de début.', 'Invalid period: the end date must follow the start date.'));
      return;
    }
    let vivant = true;
    setErreur(null);
    lireToutLeJournal((avant) => lireHistoriqueAgence(tenantId, { ...bornes, ...(avant ? { avant } : {}) }), { periode: false, plafondPages: PAGES })
      .then((lu) => {
        if (!vivant || 'ancienne' in lu) return;
        setLignes(lu.entries);
        setTronque(lu.tronque);
      })
      .catch((err: unknown) => {
        if (!vivant) return;
        // La console part avant l'API : la route n'existe pas encore.
        if (err instanceof ApiError && err.status === 404) setAbsent(true);
        else setErreur(erreurDeChargement(err, t));
      });
    return () => { vivant = false; };
  }, [tenantId, periode, t]);

  if (absent) return null;

  const nom = (c: LigneHistoriqueAgence['client']): string => (c === null ? '' : c.nom ?? t('Ancien client', 'Former client'));
  const clients = [...new Map((lignes ?? []).flatMap((l) => (l.client ? [[l.client.id, nom(l.client)] as const] : []))).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  // Le client choisi peut ne plus être dans la période : le choix retombe sur tous.
  const choisi = clients.some(([id]) => id === client) ? client : '';
  const vues = (lignes ?? []).filter((l) => choisi === '' || l.client?.id === choisi);
  const phrase = (l: LigneHistoriqueAgence): string => phraseHistorique(l, { t, euros, jour: (iso) => dayLabel(iso, locale) });
  const entetes = { quand: t('Date', 'Date'), quoi: t('Ce qui s’est passé', 'What happened'), client: t('Client', 'Client'), somme: t('Montant (factures TTC)', 'Amount (invoices incl. VAT)'), par: t('Par', 'By') };

  function exporter(): void {
    const corps = vues.map((l) => [l.at, phrase(l), nom(l.client), sommeHistorique(l)?.toFixed(2) ?? '', l.par ?? '']);
    const suffixe = periode.du || periode.au ? `-${periode.du || 'debut'}-${periode.au || 'fin'}` : '';
    downloadCsv(`${t('historique-agence', 'agency-history')}${suffixe}.csv`, toCsv([entetes.quand, entetes.quoi, entetes.client, `${entetes.somme} (EUR)`, entetes.par], corps));
  }

  return (
    <section id="historique-agence" className={cardCls} data-testid="agence-historique">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink-900">{t('Historique du compte', 'Account history')}</h2>
          <p className="mt-1 text-sm text-ink-500">
            {t('Clients ajoutés, formules, numéros, paiements, Crédit IA : tout ce qui s’est passé, gardé deux ans.', 'Clients added, plans, numbers, payments, AI credit: everything that happened, kept for two years.')}
          </p>
        </div>
        <div className="sans-impression flex gap-2">
          <Bouton variante="secondaire" taille="petite" onClick={exporter} disabled={vues.length === 0 || tronque} data-testid="historique-csv">CSV</Bouton>
          {vues.length > 0 && !tronque && <BoutonPdf zone="historique-agence" />}
        </div>
      </div>
      <div className="sans-impression mt-3 flex flex-wrap items-center gap-3 text-sm text-ink-500">
        <label className="flex items-center gap-2">{t('Du', 'From')}
          <input type="date" className={`${inputCls} w-40`} value={periode.du} onChange={(e) => setPeriode({ ...periode, du: e.target.value })} data-testid="historique-du" />
        </label>
        <label className="flex items-center gap-2">{t('au', 'to')}
          <input type="date" className={`${inputCls} w-40`} value={periode.au} onChange={(e) => setPeriode({ ...periode, au: e.target.value })} data-testid="historique-au" />
        </label>
        {clients.length > 0 && (
          <select className={`${inputCls} w-56`} value={choisi} onChange={(e) => setClient(e.target.value)} aria-label={entetes.client} data-testid="historique-client">
            <option value="">{t('Tous les clients', 'All clients')}</option>
            {clients.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
          </select>
        )}
      </div>
      {erreur && <p className="mt-3 text-sm text-danger" data-testid="historique-erreur">{erreur}</p>}
      {tronque && <p className="mt-3 text-sm text-alerte-700" data-testid="historique-tronque">{t('Il y a plus de lignes que l’écran n’en montre : choisissez une période plus courte pour l’exporter.', 'There are more lines than the screen shows: choose a shorter period to export it.')}</p>}
      {lignes === null ? (!erreur && <Squelette forme="lignes" className="mt-3" />) : vues.length === 0 ? (
        <p className="mt-3 text-sm text-ink-500" data-testid="historique-vide">{t('Rien sur cette période.', 'Nothing in this period.')}</p>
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
              {vues.map((l) => {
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
