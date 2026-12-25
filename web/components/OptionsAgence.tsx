'use client';

import { useState } from 'react';
import { Bouton } from '@/components/Bouton';
import { useConfirmation } from '@/components/Confirmation';
import { MbaNotice } from '@/components/MbaNotice';
import { choisirOptionAgence, type VueOptionAgence } from '@/lib/api/agence';
import { ApiError, erreurDeChargement } from '@/lib/http';
import { useT } from '@/lib/i18n';
import { titreOption } from '@/lib/options-agence';
import type { OptionAgence } from '@/lib/partage/options-agence';

/** LES OPTIONS D'UNE AGENCE, au mois : prises et arrêtées d'un clic confirmé, qui dit la somme et la règle du mois entamé. */
export function OptionsAgence({ tenantId, options, euros, jour, relire }: {
  tenantId: string;
  options: VueOptionAgence[];
  euros: (centimes: number) => string;
  jour: (iso: string) => string;
  relire: () => Promise<void>;
}) {
  const t = useT();
  const confirmer = useConfirmation();
  const [enCours, setEnCours] = useState<OptionAgence | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const quoi: Record<OptionAgence, string> = {
    support: t('Vos demandes au Support passent avant les autres.', 'Your Support requests are handled before the others.'),
    widget: t('« Propulsé par », suivi du nom de votre marque, sous le widget WhatsApp de vos clients. Sans cette option, il ne porte aucun nom.',
      '“Powered by”, followed by your brand name, under your clients’ WhatsApp widget. Without this option, it shows no name.'),
  };

  async function choisir(o: VueOptionAgence, prise: boolean): Promise<void> {
    const titre = titreOption(o.option, t);
    const prix = euros(o.centimes);
    const message = !prise
      ? o.payeJusquAu === null
        ? t('Si son premier mois n’a pas commencé, elle s’arrête sans rien payer. Sinon, elle reste jusqu’à la fin de ce mois, qui est dû.', 'If its first month has not started, it stops with nothing to pay. Otherwise it stays until the end of that month, which is due.')
        : t(`Tout mois entamé est dû : vous la gardez jusqu’au ${jour(o.payeJusquAu)}.`, `Any month started is due: you keep it until ${jour(o.payeJusquAu)}.`)
      : o.payeJusquAu !== null
        ? t(`Elle est déjà payée jusqu’au ${jour(o.payeJusquAu)} : elle continue, sans rien payer de plus d’ici là.`, `It is already paid until ${jour(o.payeJusquAu)}: it continues, with nothing more to pay until then.`)
        : t(`${prix} HT par mois : un premier mois débité dans les heures qui viennent, puis à la même date chaque mois. Tout mois entamé est dû.`,
          `${prix} excl. VAT per month: a first month charged in the next few hours, then on the same date every month. Any month started is due.`);
    const oui = await confirmer({ titre, message, confirmer: prise ? t('Ajouter', 'Add') : t('Arrêter', 'Stop') });
    if (!oui) return;
    setEnCours(o.option);
    setErreur(null);
    try {
      await choisirOptionAgence(tenantId, o.option, prise);
      await relire();
    } catch (err) {
      setErreur(err instanceof ApiError ? err.message : erreurDeChargement(err, t));
    } finally {
      setEnCours(null);
    }
  }

  return (
    <section className="space-y-3" data-testid="agence-options">
      <h2 className="text-base font-semibold text-ink-900">{t('Options', 'Options')}</h2>
      {erreur && <MbaNotice kind="error" testid="options-erreur">{erreur}</MbaNotice>}
      <ul className="divide-y divide-ink-100 rounded-carte border border-ink-200 bg-white">
        {options.map((o) => (
          <li key={o.option} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4" data-testid={`option-${o.option}`}>
            <div className="min-w-0 flex-1 basis-64">
              <p className="text-sm font-medium text-ink-900">
                {titreOption(o.option, t)}
                {o.prise && <span className="ml-2 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">{t('Active', 'Active')}</span>}
              </p>
              <p className="mt-0.5 text-sm text-ink-500">{quoi[o.option]}</p>
              {!o.prise && o.payee && (
                <p className="mt-0.5 text-sm text-ink-700" data-testid={`option-${o.option}-fin`}>
                  {o.payeJusquAu === null ? t('Arrêt demandé', 'Stop requested')
                    : t(`Arrêtée : elle reste jusqu’au ${jour(o.payeJusquAu)}.`, `Stopped: it stays until ${jour(o.payeJusquAu)}.`)}
                </p>
              )}
            </div>
            <p className="text-sm tabular-nums text-ink-900">{t(`${euros(o.centimes)} HT par mois`, `${euros(o.centimes)} excl. VAT per month`)}</p>
            {(o.prise || o.enVente) && (
              <Bouton variante="secondaire" taille="petite" enCours={enCours === o.option} disabled={enCours !== null}
                onClick={() => { void choisir(o, !o.prise); }} data-testid={`option-${o.option}-geste`}>
                {o.prise ? t('Arrêter', 'Stop') : o.payee ? t('Reprendre', 'Resume') : t('Ajouter', 'Add')}
              </Bouton>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
