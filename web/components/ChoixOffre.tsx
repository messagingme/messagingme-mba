'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Bouton, classesBouton } from '@/components/Bouton';
import { Icone } from '@/components/Icone';
import { useT } from '@/lib/i18n';
import { payerPro } from '@/lib/api/offre';
import { ApiError, erreurDeChargement } from '@/lib/http';
import type { VueOffre } from '@/lib/offre';
import { CARTES_OFFRE, QUESTION_OFFRE, type FormuleChoisie } from '@/lib/questions-numero';

/**
 * LA FORMULE, AU PREMIER ÉCRAN D'UN ESPACE NEUF (lot 3b, Julien, 2026-11-09). Les quatre cartes de la vitrine, à ses
 * mots (`CARTES_OFFRE`), chacune avec le geste de la console :
 * - Free : la suite d'aujourd'hui, « Qui paie vos messages à Meta ? » (`surFree`) ;
 * - Pro : la page de Stripe, mensuelle, avec l'essai quand l'espace y a droit (décision de Julien du 2026-11-10 :
 *   « Stripe direct, puis le numéro ») ; le retour de Stripe ramène au numéro (`suiteApresPro`). Un Pro qui n'est pas en
 *   vente (prix non posé, 404 ou 503) se demande au Support, comme sur la page de l'offre ;
 * - Business et Entreprise : le formulaire de contact de la console, son sujet prérempli.
 * - Solo (Julien, 2026-12-17 : « il faut aussi intégrer l'offre Solo ») : entre la Free et le Pro, seulement quand il est
 *   en vente (`prixSolo` et la colonne `solo` de la grille, que le serveur ne rend qu'avec ses prix Stripe posés), payé sur
 *   la page de Stripe comme sur la page Offre (`SoloOffre`), son prix lu au serveur, jamais écrit ici.
 */
/** Le Solo s'intercale avant le Pro : un repère, sa carte se lit au serveur. */
const SOLO = Symbol('solo');
/** Un prix en euros, sans centimes quand il n'en a pas (« 15 € »), comme `SoloOffre`. */
const euros = (centimes: number): string => `${(centimes / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`;

export function ChoixOffre({ tenantId, vue, surFree }: { tenantId: string; vue: VueOffre; surFree: () => void }) {
  const t = useT();
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [proIndisponible, setProIndisponible] = useState(vue.prixPro === null);
  const essai = vue.essai?.possible === true;

  const prixSolo = vue.grille.solo ? vue.prixSolo : null;
  const contactsSolo = vue.grille.solo?.limites.contacts ?? null;

  async function essayerPro(formule: 'pro' | 'solo' = 'pro'): Promise<void> {
    setEnCours(true);
    setErreur(null);
    try {
      window.location.assign((await payerPro(tenantId, 'mois', formule)).url);
    } catch (err) {
      setEnCours(false);
      if (err instanceof ApiError && (err.status === 404 || err.status === 503)) { setProIndisponible(true); return; }
      setErreur(erreurDeChargement(err, t));
    }
  }

  const geste = (offre: FormuleChoisie) => {
    if (offre === 'free') {
      return <Bouton type="button" variante="secondaire" className="w-full" onClick={surFree} data-testid="offre-choisir-free">{t('Continuer avec Free', 'Continue with Free')}</Bouton>;
    }
    if (offre === 'pro') {
      return proIndisponible ? (
        <Link href="/support?sujet=pro" className={classesBouton('principal', 'normale', 'w-full')} data-testid="offre-choisir-pro-support">{t('Passer en Pro', 'Switch to Pro')}</Link>
      ) : (
        <Bouton type="button" className="w-full" enCours={enCours} disabled={enCours} onClick={() => { void essayerPro('pro'); }} data-testid="offre-choisir-pro">
          {essai ? t('Essayer Pro 14 jours', 'Try Pro for 14 days') : t('Passer en Pro', 'Switch to Pro')}
        </Bouton>
      );
    }
    return (
      <Link href={`/support?sujet=${offre}`} className={classesBouton('secondaire', 'normale', 'w-full')} data-testid={`offre-choisir-${offre}`}>
        {t('Nous contacter', 'Contact us')}
      </Link>
    );
  };

  return (
    <section data-testid="choix-offre" className="mt-6 rounded-carte border border-ink-200 bg-white p-5">
      <h2 className="text-base font-semibold text-ink-900">{t(QUESTION_OFFRE.texte.fr, QUESTION_OFFRE.texte.en)}</h2>
      <p className="mt-1 text-xs"><a href={t(QUESTION_OFFRE.tarifs.fr, QUESTION_OFFRE.tarifs.en)} target="_blank" rel="noopener" className="font-semibold text-ink-900 underline" data-testid="offre-comparer">{t(QUESTION_OFFRE.precision.fr, QUESTION_OFFRE.precision.en)}</a></p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {CARTES_OFFRE.flatMap((c) => (c.offre === 'pro' && prixSolo ? [SOLO, c] : [c])).map((c) => typeof c === 'symbol' ? (
          prixSolo && (
            <div key="solo" className="grid grid-rows-[1fr_auto] gap-3">
              <div data-testid="carte-offre-solo" className="rounded-carte border border-ink-200 p-4">
                <div className="text-sm font-semibold text-ink-900">Solo</div>
                <p className="mt-1 text-2xl font-bold text-ink-900">{euros(prixSolo.moisCentimes)}</p>
                <p className="text-xs text-ink-500">{t('HT par mois', 'excl. VAT a month')}</p>
                <p className="mt-3 border-t border-ink-100 pt-2 text-xs text-ink-700">
                  {contactsSolo !== null
                    ? t(`La console du Pro pour un seul utilisateur, jusqu’à ${contactsSolo.toLocaleString('fr-FR')} contacts`, `The Pro console for a single user, up to ${contactsSolo.toLocaleString('en-GB')} contacts`)
                    : t('La console du Pro pour un seul utilisateur', 'The Pro console for a single user')}
                </p>
              </div>
              <div>
                <Bouton type="button" variante="secondaire" className="w-full" enCours={enCours} disabled={enCours} onClick={() => { void essayerPro('solo'); }} data-testid="offre-choisir-solo">
                  {t('Passer en Solo', 'Switch to Solo')}
                </Bouton>
              </div>
            </div>
          )
        ) : (
          <div key={c.offre} className="grid grid-rows-[1fr_auto] gap-3">
            <div data-testid={`carte-offre-${c.offre}`} className={`rounded-carte border p-4 ${c.offre === 'pro' ? 'border-ink-900' : 'border-ink-200'}`}>
              {/* L'essai, seulement à un espace qui y a droit (jaune 2 de la relecture). */}
              {c.badge && (c.offre !== 'pro' || essai) && (
                <p data-testid="carte-offre-essai" className="mb-2 inline-block rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">
                  {t(c.badge.fr, c.badge.en)}
                </p>
              )}
              <div className="text-sm font-semibold text-ink-900">{t(c.titre.fr, c.titre.en)}</div>
              <p className="mt-1 text-2xl font-bold text-ink-900">{t(c.prix.fr, c.prix.en)}</p>
              {c.unite && <p className="text-xs text-ink-500">{t(c.unite.fr, c.unite.en)}</p>}
              {c.note && <p className="mt-3 border-t border-ink-100 pt-2 text-xs text-ink-700">{t(c.note.fr, c.note.en)}</p>}
              <ul className="mt-2 space-y-1 text-sm text-ink-700">
                {c.plus.map((p) => (
                  <li key={p.fr} className="flex gap-2"><Icone nom="valide" taille="ligne" className="mt-0.5 shrink-0 text-succes" titre={t('Pour', 'For')} />{t(p.fr, p.en)}</li>
                ))}
                {c.moins.map((m) => (
                  <li key={m.fr} className="flex gap-2"><Icone nom="refuse" taille="ligne" className="mt-0.5 shrink-0 text-ink-500" titre={t('Contre', 'Against')} />{t(m.fr, m.en)}</li>
                ))}
              </ul>
            </div>
            <div>{geste(c.offre)}</div>
          </div>
        ))}
      </div>
      {erreur && <p className="mt-3 rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{erreur}</p>}
    </section>
  );
}
