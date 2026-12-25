'use client';

import { useEffect, useState } from 'react';
import { Bouton } from '@/components/Bouton';
import { Squelette } from '@/components/Squelette';
import { useT, useLocale } from '@/lib/i18n';
import { balise } from '@/lib/locale';
import { erreurDeChargement } from '@/lib/http';
import { portailAgence } from '@/lib/api/agence';
import { downloadCsv, toCsv } from '@/lib/csv';
import { titreVendu } from '@/lib/historique-agence';
import { lireFactures, portailPro, type FactureEspace, type StatutFacture } from '@/lib/api/offre';

/**
 * « VOS FACTURES » (2026-10-26, demande de Julien : un lien clair vers les factures ; tranché le même jour : elles se
 * LISENT dans la console). Toutes celles de l'espace chez Stripe, Pro, numéro et recharges, les plus récentes d'abord,
 * avec leur page et leur PDF hébergés par Stripe.
 *
 * ⚠️ UNE API PLUS ANCIENNE (404) OU STRIPE PAS CONFIGURÉ (503) : la section ne s'affiche pas, rien à promettre. Une
 * lecture qui échoue chez Stripe se dit, la page reste.
 * 🔴 Chaque lien s'ouvre dans un nouvel onglet, sans `opener` : la page de Stripe n'a pas à pouvoir piloter la console.
 */
export function FacturesEspace({ tenantId, agence = false }: { tenantId: string; agence?: boolean }) {
  const t = useT();
  const { locale } = useLocale();
  const [etat, setEtat] = useState<{ factures: FactureEspace[]; plusSurStripe: boolean } | null | undefined>(undefined);
  const [erreur, setErreur] = useState<string | null>(null);
  const [portail, setPortail] = useState(false);

  useEffect(() => {
    let vivant = true;
    lireFactures(tenantId)
      .then((r) => { if (vivant) setEtat(r); })
      .catch((err: unknown) => {
        if (!vivant) return;
        setEtat(null);
        setErreur(erreurDeChargement(err, t));
      });
    return () => { vivant = false; };
  }, [tenantId, t]);

  async function ouvrirPortail(): Promise<void> {
    setPortail(true);
    try {
      window.location.assign((await (agence ? portailAgence : portailPro)(tenantId)).url);
    } catch (err) {
      setPortail(false);
      setErreur(erreurDeChargement(err, t));
    }
  }

  // Indisponible (API plus ancienne, Stripe pas configuré) : rien à montrer.
  if (etat === null && erreur === null) return null;

  const fr = balise(locale);
  const date = (iso: string): string => new Date(iso).toLocaleDateString(fr, { day: 'numeric', month: 'long', year: 'numeric' });
  const montant = (f: FactureEspace): string => {
    try {
      return new Intl.NumberFormat(fr, { style: 'currency', currency: f.devise.toUpperCase() }).format(f.totalCentimes / 100);
    } catch {
      return `${(f.totalCentimes / 100).toLocaleString(fr)} ${f.devise.toUpperCase()}`;
    }
  };
  const OBJETS: Record<Exclude<FactureEspace['objet'], 'autre'>, string> = {
    pro: t('Abonnement Pro', 'Pro subscription'),
    numero: t('Numéro WhatsApp', 'WhatsApp number'),
    option_ligne_credit: t('Option ligne de crédit', 'Credit line option'),
    recharge_ligne_credit: t('Recharge de la ligne de crédit', 'Credit line top-up'),
    recharge_credit_ia: t('Recharge du crédit IA', 'AI credit top-up'),
    agence: t('Vos clients', 'Your clients'),
  };
  const objet = (f: FactureEspace): string => (f.objet === 'autre' ? (f.libelle ?? t('Facture', 'Invoice'))
    : f.vente === null ? OBJETS[f.objet]
      : [f.vente.client, titreVendu({ objet: f.vente.objet, formule: f.vente.formule ?? undefined }, t)].filter(Boolean).join(', '));
  const STATUTS: Record<StatutFacture, { libelle: string; classes: string }> = {
    payee: { libelle: t('Payée', 'Paid'), classes: 'bg-succes-50 text-succes-700' },
    a_regler: { libelle: t('À régler', 'Due'), classes: 'bg-alerte-50 text-alerte-700' },
    impayee: { libelle: t('Impayée', 'Unpaid'), classes: 'bg-danger-50 text-danger-700' },
    annulee: { libelle: t('Annulée', 'Void'), classes: 'bg-ink-100 text-ink-700' },
  };
  function exporter(factures: FactureEspace[]): void {
    const entetes = [t('Date', 'Date'), t('Numéro', 'Number'), t('Objet', 'For'), t('Total HT', 'Total excl. VAT'), t('Total TTC', 'Total incl. VAT'), t('Devise', 'Currency'), t('État', 'Status'), 'PDF'];
    const somme = (centimes: number | null): string => (centimes === null ? '' : (centimes / 100).toFixed(2));
    downloadCsv(`${t('factures', 'invoices')}.csv`, toCsv(entetes, factures.map((f) => [
      f.le.slice(0, 10), f.numero ?? '', objet(f), somme(f.totalHtCentimes), somme(f.totalCentimes), f.devise.toUpperCase(), STATUTS[f.statut].libelle, f.urlPdf ?? '',
    ])));
  }
  const lien = 'text-xs font-medium text-brand-600 hover:underline';

  return (
    <section className="rounded-carte border border-ink-200 bg-white p-5" data-testid="offre-factures">
      <div className="flex items-start justify-between gap-3">
        <h2 className={`font-semibold text-ink-900 ${agence ? 'text-base' : 'text-sm'}`}>{t('Vos factures', 'Your invoices')}</h2>
        {etat && etat.factures.length > 0 && (
          <Bouton variante="secondaire" taille="petite" onClick={() => exporter(etat.factures)} data-testid="offre-factures-csv">CSV</Bouton>
        )}
      </div>
      <p className="mt-1 text-xs text-ink-500">
        {agence ? t('Une facture par client, à sa date, et vos recharges, montants TTC. Chaque facture s’ouvre sur la page de Stripe, avec son PDF.',
          'One invoice per client, on their date, and your top-ups, amounts incl. VAT. Each invoice opens on Stripe’s page, with its PDF.')
          : t('Abonnement, numéro, ligne de crédit et crédit IA, montants TTC. Chaque facture s’ouvre sur la page de Stripe, avec son PDF.',
          'Subscription, number, credit line and AI credit, amounts incl. VAT. Each invoice opens on Stripe’s page, with its PDF.')}
      </p>
      {etat === undefined && <Squelette forme="carte" className="mt-3" />}
      {etat && etat.factures.length === 0 && (
        <p className="mt-3 text-sm text-ink-500" data-testid="offre-factures-vide">{t('Aucune facture pour l’instant.', 'No invoice yet.')}</p>
      )}
      {etat && etat.factures.length > 0 && (
        <ul className="mt-3 divide-y divide-ink-100">
          {etat.factures.map((f) => (
            <li key={f.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 text-sm" data-testid="offre-facture" data-statut={f.statut}>
              <span className="min-w-0 text-ink-900">
                {objet(f)}
                <span className="ml-2 text-xs text-ink-500">{date(f.le)}{f.numero ? ` · ${f.numero}` : ''}</span>
              </span>
              <span className="flex items-baseline gap-3">
                <span className="tabular-nums text-ink-900">{montant(f)}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUTS[f.statut].classes}`}>{STATUTS[f.statut].libelle}</span>
                {f.urlPage && (
                  <a href={f.urlPage} target="_blank" rel="noopener noreferrer" className={lien} data-testid="offre-facture-voir">
                    {f.statut === 'a_regler' ? t('Régler', 'Pay') : t('Voir', 'View')}
                  </a>
                )}
                {f.urlPdf && (
                  <a href={f.urlPdf} target="_blank" rel="noopener noreferrer" className={lien} data-testid="offre-facture-pdf">PDF</a>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {etat?.plusSurStripe && (
        <p className="mt-3 text-xs text-ink-500" data-testid="offre-factures-plus">
          {t('Les factures plus anciennes sont sur la page de Stripe.', 'Older invoices are on Stripe’s page.')}{' '}
          <button type="button" onClick={() => void ouvrirPortail()} disabled={portail} className={lien}>
            {t('Les voir', 'See them')}
          </button>
        </p>
      )}
      {erreur && <p className="mt-2 text-sm text-danger" data-testid="offre-factures-erreur">{erreur}</p>}
    </section>
  );
}
