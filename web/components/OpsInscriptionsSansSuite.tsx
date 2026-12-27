'use client';

import { useEffect, useState } from 'react';
import { getOpsInscriptionsSansSuite } from '@/lib/api/compte';
import { useT, useLocale } from '@/lib/i18n';
import { balise, NOMS_LANGUES, estLangue } from '@/lib/locale';
import { LIMITE_ADRESSES_SANS_SUITE, type VueAdressesSansSuite } from '@/lib/partage/inscription';

/**
 * LES ADRESSES LAISSÉES À L'INSCRIPTION SANS CRÉER D'ESPACE (plan docs/superpowers/plans/2026-12-23-relance-des-inscriptions.md),
 * en haut de l'onglet « Activation » : à qui écrire soi-même, d'où ils venaient, ce qu'ils ont déjà reçu. Une lecture à part :
 * illisible, ou absente d'une API plus ancienne, elle ne cache pas l'activation. La session perdue, l'onglet la voit déjà.
 */
export function OpsInscriptionsSansSuite({ jeton }: { jeton: string }) {
  const t = useT();
  const { locale } = useLocale();
  const [vue, setVue] = useState<VueAdressesSansSuite | null>(null);

  useEffect(() => {
    let vivant = true;
    getOpsInscriptionsSansSuite(jeton).then((v) => { if (vivant) setVue(v); }).catch(() => { if (vivant) setVue(null); });
    return () => { vivant = false; };
  }, [jeton]);

  if (vue === null) return null;
  const quand = (iso: string): string => new Date(iso).toLocaleString(balise(locale), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <section className="rounded-carte border border-ink-200 bg-white p-5" data-testid="ops-sans-suite">
      <h3 className="text-sm font-semibold text-ink-900">
        {t('E-mail laissé, espace pas créé', 'E-mail left, workspace not created')} ({vue.tronquee ? `${LIMITE_ADRESSES_SANS_SUITE}+` : vue.adresses.length})
      </h3>
      <p className="mt-1 text-xs text-ink-500">
        {t(
          'Ils ont demandé leur lien sans l’ouvrir. Deux relances partent seules, trois heures puis trois jours après. Une adresse sort de la liste dès qu’elle a un compte, ou si la personne demande à ne plus rien recevoir.',
          'They asked for their link and did not open it. Two reminders go out on their own, three hours then three days later. An address leaves the list once it has an account, or if the person asks to receive nothing more.',
        )}
      </p>
      {vue.adresses.length === 0 ? (
        <p className="mt-3 text-sm text-ink-700">{t('Personne en ce moment.', 'Nobody right now.')}</p>
      ) : (
        <div className="mt-3 max-h-96 overflow-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-ink-100 text-left text-xs text-ink-500">
                <th className="py-2 pr-3 font-medium">{t('Adresse', 'Address')}</th>
                <th className="px-3 py-2 font-medium">{t('Demande', 'Request')}</th>
                <th className="px-3 py-2 font-medium">{t('Venu de', 'From')}</th>
                <th className="px-3 py-2 font-medium">{t('Relances', 'Reminders')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {vue.adresses.map((a) => (
                <tr key={a.email} data-testid="ops-sans-suite-ligne">
                  <td className="py-2 pr-3">
                    {/* Encodée : l'adresse vient d'un anonyme, un « ?bcc= » y glisserait un destinataire caché. */}
                    <a className="font-medium text-brand-600 underline-offset-2 hover:underline" href={`mailto:${encodeURIComponent(a.email)}`}>{a.email}</a>
                    <div className="text-xs text-ink-500">
                      {estLangue(a.langue) ? NOMS_LANGUES[a.langue] : a.langue}
                      {a.offrePro && ` · ${t('voulait le Pro', 'wanted Pro')}`}
                      {a.offreSolo && ` · ${t('voulait le Solo', 'wanted Solo')}`}
                      {a.offreAgence && ` · ${t('voulait ouvrir une agence', 'wanted to open an agency')}`}
                      {a.application && ` · ${t('depuis une IA', 'from an AI')}`}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-xs text-ink-700">{quand(a.demandeeLe)}</td>
                  <td className="px-3 py-2 text-xs text-ink-700">{a.provenance ?? t('Inconnu', 'Unknown')}</td>
                  <td className="px-3 py-2 text-xs text-ink-700">
                    {a.relances.length === 0 ? t('Aucune encore', 'None yet') : a.relances.map(quand).join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
