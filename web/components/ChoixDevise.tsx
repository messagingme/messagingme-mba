'use client';

import { useState } from 'react';
import { useLocale, useT } from '@/lib/i18n';
import { balise } from '@/lib/locale';
import { retenirDevise } from '@/lib/devise';
import { erreurDeChargement } from '@/lib/http';
import type { VueOffre } from '@/lib/offre';
import type { Devise } from '@/lib/partage/devises';
import { inputClsAuto } from '@/lib/ui';
import { relireOffre } from '@/lib/use-offre';

/** « Livre turque (₺) », dans la langue affichée : le navigateur connaît les noms et les symboles des devises. */
function nomDeLaDevise(devise: Devise, langue: string): string {
  const code = devise.toUpperCase();
  const nom = new Intl.DisplayNames([langue], { type: 'currency' }).of(code) ?? code;
  const symbole = new Intl.NumberFormat(langue, { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })
    .formatToParts(0).find((p) => p.type === 'currency')?.value;
  return `${nom.charAt(0).toLocaleUpperCase(langue)}${nom.slice(1)} (${symbole ?? code})`;
}

/**
 * LA DEVISE DES PRIX, au choix de la personne (Julien, 2026-12-25 : le pays la propose, « on peut changer la devise »), sous les
 * cartes du tunnel et sur la page Offre. Les prix de l'écran suivent, parce que l'offre est relue. Rien à choisir, donc rien
 * d'affiché : une seule devise en vente, ou un abonnement qui court (`figee`, Stripe refuserait une autre devise).
 */
export function ChoixDevise({ tenantId, vue, disabled = false }: { tenantId: string; vue: VueOffre; disabled?: boolean }) {
  const t = useT();
  const { locale } = useLocale();
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const { code, figee, enVente } = vue.devise;
  if (figee || enVente.length < 2) return null;

  async function choisir(devise: Devise): Promise<void> {
    setEnCours(true);
    setErreur(null);
    try {
      await retenirDevise(tenantId, devise, true);
    } catch (err) {
      setErreur(erreurDeChargement(err, t));
    }
    // Refusée aussi : un abonnement vient peut-être de figer la devise, et l'écran doit alors la dire.
    await relireOffre(tenantId);
    setEnCours(false);
  }

  return (
    <div data-testid="choix-devise">
      <label className="inline-flex max-w-full flex-wrap items-center gap-2 text-sm text-ink-500">
        {t('Prix hors taxes en', 'Prices excluding VAT in')}
        <select
          value={code} disabled={disabled || enCours} onChange={(e) => { void choisir(e.target.value as Devise); }}
          data-testid="choix-devise-menu" className={`${inputClsAuto} max-w-full bg-white`}
        >
          {enVente.map((d) => <option key={d} value={d}>{nomDeLaDevise(d, balise(locale))}</option>)}
        </select>
      </label>
      {erreur && <p className="mt-2 text-sm text-danger-700" data-testid="choix-devise-erreur">{erreur}</p>}
    </div>
  );
}
