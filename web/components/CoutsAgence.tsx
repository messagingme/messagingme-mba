'use client';

import { useEffect, useState } from 'react';
import { Bouton } from '@/components/Bouton';
import { BoutonPdf } from '@/components/BoutonPdf';
import { HistoriqueAgence } from '@/components/HistoriqueAgence';
import { Squelette } from '@/components/Squelette';
import { lireCoutsAgence, lireHistoriqueAgence } from '@/lib/api/agence';
import { filtreParMot, parClient, periodesToutes, titreCout, totauxDesCouts } from '@/lib/couts-agence';
import { downloadCsv, toCsv } from '@/lib/csv';
import { dateLongue } from '@/lib/day';
import { phraseHistorique } from '@/lib/historique-agence';
import { ApiError, erreurDeChargement } from '@/lib/http';
import { useLocale, useT } from '@/lib/i18n';
import { bornesDePeriode, lireToutLeJournal } from '@/lib/journal';
import type { LigneCoutAgence } from '@/lib/partage/couts-agence';
import type { LigneHistoriqueAgence } from '@/lib/partage/historique-agence';
import { todayParis } from '@/lib/range';
import { cardCls, inputCls } from '@/lib/ui';

/** Au plus 2 000 lignes d'historique à l'écran : au-delà, il demande une période plus courte plutôt que d'exporter un historique coupé. */
const PAGES = 4;

/** `couts` à `null` : ils n'ont pas pu se lire, ou l'API d'avant n'a pas cette route ; l'historique reste. */
interface Lu { couts: LigneCoutAgence[] | null; historique: LigneHistoriqueAgence[]; tronque: boolean }

/**
 * CE QUE LES CLIENTS D'UNE AGENCE LUI ONT COÛTÉ, IA COMPRISE, et l'historique de son compte : UNE période et UN mot pour les deux. Le mot se
 * cherche dans ce qui est écrit à l'écran (un client, une formule, « IA ») : il ne relit rien. Les CSV et les PDF disent ce qui est affiché.
 * `version` change quand son crédit ou ses options ont bougé : tout se relit, la période et le mot restent.
 */
export function CoutsAgence({ tenantId, euros, version }: { tenantId: string; euros: (centimes: number) => string; version: string }) {
  const t = useT();
  const { locale } = useLocale();
  const [raccourcis] = useState(() => periodesToutes(todayParis()));
  const [periode, setPeriode] = useState(raccourcis.mois);
  const [mot, setMot] = useState('');
  const [lu, setLu] = useState<Lu | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    // Une période qui se lit, ou qui ne se lit pas : jamais les montants de la précédente, qui s'exporteraient sous le nom de la nouvelle.
    setLu(null);
    const bornes = bornesDePeriode(periode.du, periode.au);
    if (bornes === null) {
      setErreur(t('Période illisible : la date de fin doit suivre la date de début.', 'Invalid period: the end date must follow the start date.'));
      return;
    }
    let vivant = true;
    setErreur(null);
    Promise.all([
      lireCoutsAgence(tenantId, bornes).catch((err: unknown) => {
        // La console part avant l'API : une route qui n'existe pas encore se tait. Une panne se dit, et l'historique reste.
        if (vivant && !(err instanceof ApiError && err.status === 404)) setErreur(erreurDeChargement(err, t));
        return null;
      }),
      lireToutLeJournal((avant) => lireHistoriqueAgence(tenantId, { ...bornes, ...(avant ? { avant } : {}) }), { periode: false, plafondPages: PAGES }),
    ])
      .then(([couts, h]) => {
        if (vivant && !('ancienne' in h)) setLu({ couts, historique: h.entries, tronque: h.tronque });
      })
      .catch((err: unknown) => { if (vivant) setErreur(erreurDeChargement(err, t)); });
    return () => { vivant = false; };
  }, [tenantId, periode, version, t]);

  const jour = (iso: string): string => dateLongue(iso, locale);
  const nom = (c: LigneCoutAgence['client'], sans: string): string => (c === null ? sans : c.nom ?? t('Ancien client', 'Former client'));
  const chezLAgence = t('Votre agence', 'Your agency');
  const clients = [...new Set([...(lu?.couts ?? []), ...(lu?.historique ?? [])].flatMap((l) => (l.client?.nom ? [l.client.nom] : [])))].sort((a, b) => a.localeCompare(b));
  const garde = filtreParMot(mot, clients);
  const couts = (lu?.couts ?? []).filter((l) => garde(nom(l.client, chezLAgence), titreCout(l, t)));
  const historique = (lu?.historique ?? []).filter((l) => garde(nom(l.client, ''), phraseHistorique(l, { t, euros, jour }), l.par ?? ''));
  const totaux = totauxDesCouts(couts);
  /** Moins d'un centime ne se lit pas « 0 € », et rien ne se lit « -0 € ». */
  const montant = (micro: number): string => (micro > 0 && micro < 5_000 ? `< ${euros(1)}` : euros(Math.round(micro / 10_000) + 0));

  const borne = (j: string): string => jour(`${j}T12:00:00Z`);
  const quand = periode.du && periode.au ? t(`Du ${borne(periode.du)} au ${borne(periode.au)}`, `From ${borne(periode.du)} to ${borne(periode.au)}`)
    : periode.du ? t(`Depuis le ${borne(periode.du)}`, `Since ${borne(periode.du)}`) : periode.au ? t(`Jusqu’au ${borne(periode.au)}`, `Until ${borne(periode.au)}`)
    : t('Les deux dernières années', 'The last two years');
  /** Ce que la recherche garde, écrit sur chaque carte : son PDF le porte, les champs n'y sont pas. */
  const recherche = mot.trim() === '' ? quand : `${quand}, « ${mot.trim()} »`;
  const suffixe = [periode.du, periode.au, mot.trim().replace(/[^\p{L}\p{N}]+/gu, '-')].filter((s) => s !== '').map((s) => `-${s}`).join('');

  const entetes = [t('Client', 'Client'), t('Dépense', 'Expense'), t('Montant HT', 'Amount excl. VAT')];
  const groupes = parClient(couts, (c) => nom(c, chezLAgence));
  const exporter = (): void => downloadCsv(`${t('couts-agence', 'agency-costs')}${suffixe}.csv`,
    toCsv([entetes[0]!, entetes[1]!, `${entetes[2]} (EUR)`], groupes.flatMap((g) => g.lignes.map((l) => [g.nom, titreCout(l, t), String(l.microEur / 1_000_000)]))));
  const choix: Array<[keyof typeof raccourcis, string]> = [
    ['mois', t('Ce mois-ci', 'This month')], ['dernier', t('Le mois dernier', 'Last month')], ['annee', t('Cette année', 'This year')], ['tout', t('Tout', 'All')],
  ];
  const chiffres: Array<['mois' | 'ia' | 'messages' | 'total', string]> = [
    ['mois', t('Formules et options', 'Plans and options')], ['ia', t('IA', 'AI')],
    ...(totaux.messages === 0 ? [] : [['messages', t('Messages WhatsApp', 'WhatsApp messages')] as ['messages', string]]), ['total', t('Total HT', 'Total excl. VAT')],
  ];

  return (
    <>
      <section id="couts-agence" className={cardCls} data-testid="agence-couts">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-72">
            <h2 className="text-base font-semibold text-ink-900">{t('Vos coûts', 'Your costs')}</h2>
            <p className="mt-1 text-sm text-ink-500 print:hidden">
              {t('Ce que chaque client vous a coûté, IA comprise. Choisissez une période, cherchez un client, une formule ou « IA ».', 'What each client cost you, AI included. Pick a period, search for a client, a plan or “AI”.')}
            </p>
            <p className="mt-1 text-sm text-ink-700" data-testid="couts-recherche">{recherche}</p>
          </div>
          <div className="sans-impression flex gap-2">
            <Bouton variante="secondaire" taille="petite" onClick={exporter} disabled={couts.length === 0} data-testid="couts-csv">CSV</Bouton>
            {couts.length > 0 && <BoutonPdf zone="couts-agence" />}
          </div>
        </div>
        <div className="sans-impression mt-3 flex flex-wrap items-center gap-3 text-sm text-ink-500">
          <div className="inline-flex flex-wrap gap-1 rounded-controle bg-ink-100 p-1 text-xs">
            {choix.map(([cle, libelle]) => {
              const actif = raccourcis[cle].du === periode.du && raccourcis[cle].au === periode.au;
              return (
                <button key={cle} type="button" aria-pressed={actif} onClick={() => setPeriode(raccourcis[cle])} data-testid={`couts-periode-${cle}`}
                  className={`rounded-controle px-2.5 py-1 ${actif ? 'bg-white font-medium text-brand-700' : 'text-ink-500 hover:text-ink-900'}`}>{libelle}</button>
              );
            })}
          </div>
          <label className="flex items-center gap-2">{t('Du', 'From')}
            <input type="date" className={`${inputCls} w-40`} value={periode.du} onChange={(e) => setPeriode({ ...periode, du: e.target.value })} data-testid="couts-du" />
          </label>
          <label className="flex items-center gap-2">{t('au', 'to')}
            <input type="date" className={`${inputCls} w-40`} value={periode.au} onChange={(e) => setPeriode({ ...periode, au: e.target.value })} data-testid="couts-au" />
          </label>
          <input type="search" list="couts-clients" className={`${inputCls} w-64`} value={mot} onChange={(e) => setMot(e.target.value)} maxLength={80} data-testid="couts-mot"
            placeholder={t('Un client, une formule, « IA »…', 'A client, a plan, “AI”…')} aria-label={t('Chercher dans vos coûts', 'Search your costs')} />
          <datalist id="couts-clients">{clients.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        {erreur && <p className="mt-3 text-sm text-danger" data-testid="couts-erreur">{erreur}</p>}
        {lu === null ? (!erreur && <Squelette forme="lignes" className="mt-3" />) : lu.couts === null ? null : couts.length === 0 ? (
          <p className="mt-3 text-sm text-ink-500" data-testid="couts-vide">
            {mot.trim() === '' ? t('Rien n’a été débité sur cette période.', 'Nothing was charged in this period.') : t(`Aucun coût ne correspond à « ${mot.trim()} » sur cette période.`, `No cost matches “${mot.trim()}” in this period.`)}
          </p>
        ) : (
          <>
            <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3">
              {chiffres.map(([cle, libelle]) => (
                <div key={cle}>
                  <dt className="text-xs text-ink-500">{libelle}</dt>
                  <dd className="text-xl font-semibold tabular-nums text-ink-900" data-testid={`couts-${cle}`}>{montant(totaux[cle])}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 max-h-96 overflow-auto print:max-h-none print:overflow-visible">
              <table className="w-full text-left text-sm" data-testid="couts-lignes">
                <thead className="text-xs text-ink-500">
                  <tr>{entetes.map((e, i) => <th key={e} className={`py-2 font-medium ${i === 2 ? 'text-right' : 'pr-4'}`}>{e}</th>)}</tr>
                </thead>
                {groupes.map((g) => (
                  <tbody key={g.cle} className="border-t border-ink-100 align-top" data-testid={`couts-client-${g.cle || 'agence'}`}>
                    {g.lignes.map((l, i) => (
                      <tr key={`${l.famille}:${l.poste}`}>
                        {i === 0 && <th scope="rowgroup" rowSpan={g.lignes.length + (g.lignes.length > 1 ? 1 : 0)} className="py-2 pr-4 font-medium text-ink-900">{g.nom}</th>}
                        <td className="py-2 pr-4 text-ink-700">{titreCout(l, t)}</td>
                        <td className="whitespace-nowrap py-2 text-right tabular-nums text-ink-900">{montant(l.microEur)}</td>
                      </tr>
                    ))}
                    {g.lignes.length > 1 && (
                      <tr className="font-medium text-ink-900"><td className="py-2 pr-4">{t('Total', 'Total')}</td><td className="whitespace-nowrap py-2 text-right tabular-nums">{montant(g.microEur)}</td></tr>
                    )}
                  </tbody>
                ))}
              </table>
            </div>
            {totaux.messages !== 0 && (
              <p className="mt-3 text-sm text-ink-500">{t('Les messages d’une ligne de crédit se paient sur le solde de ce client, pas sur votre crédit.', 'Messages on a credit line are paid from that client’s balance, not from your credit.')}</p>
            )}
          </>
        )}
      </section>
      {lu !== null && <HistoriqueAgence lignes={historique} tronque={lu.tronque} recherche={recherche} cherche={mot.trim() !== ''} suffixe={suffixe} euros={euros} />}
    </>
  );
}
