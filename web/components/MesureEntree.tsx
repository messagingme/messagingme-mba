'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useT } from '@/lib/i18n';
import { adresseSansArrivee, arriveeCourante } from '@/lib/arrivee';
import { ecrireChoix, useChoixMesure, type ChoixMesure } from '@/lib/mesure';
import { identifiantsPub } from '@/lib/pub';
import { Bouton } from '@/components/Bouton';

/** Les seules pages mesurées : l'entrée dans la console et la connexion du numéro. `public/mesure.js` porte la même liste. */
export type PageMesuree = '/login' | '/signup' | '/signup/confirm' | '/autoriser' | '/connecter-whatsapp' | '/brancher';

/**
 * Ce que l'arrivée apprend à GA4 et à Meta ne se dit qu'au premier cadre : la page suivante n'est plus une arrivée. 🔴 Retenu
 * par CADRE, pas par un simple « déjà dit » : React calcule parfois un affichage deux fois avant de le poser, et le second
 * calcul, le seul affiché, perdait `fbc`, `fbp` et la source (vu en essai dans un navigateur, le 2026-12-22).
 */
let cadreDeLArrivee: string | null = null;

function adresseDuCadre(page: PageMesuree, usages: string): string {
  const a = arriveeCourante();
  const p = new URLSearchParams({ page });
  const ceCadre = `${page} ${usages}`;
  cadreDeLArrivee ??= ceCadre;
  if (cadreDeLArrivee === ceCadre) {
    for (const [cle, v] of Object.entries({ ...identifiantsPub(a.recherche), _gl: a.gl, referent: a.referent, campagne: a.campagne })) if (v) p.set(cle, v);
  }
  return `/mesure.html?${p.toString()}`;
}

const LIEN = 'font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700';

/**
 * LA MESURE DES PAGES D'ENTRÉE (plan docs/superpowers/plans/2026-12-22-mesure-des-inscriptions.md) : la question de l'accord,
 * puis, une fois donné, le cadre invisible où tournent Google Analytics et le pixel de Meta (`public/mesure.html`).
 *
 * La question ne se pose qu'à qui n'a pas déjà répondu sur la vitrine : une barre, une phrase, deux boutons, le détail derrière
 * « Personnaliser ». 🔴 Refuser se fait en un clic, à côté d'accepter, et rien ne part avant le clic. Sur `/login`, elle ne se pose qu'à qui vient de nos sites : un client qui ouvre sa
 * console n'est pas un visiteur. Collée en bas mais DANS la page, elle ne recouvre jamais pour de bon un bouton.
 */
export function MesureEntree({ page }: { page: PageMesuree }) {
  const t = useT();
  const { locale } = useLocale();
  const choix = useChoixMesure();
  const [rouverte, setRouverte] = useState(false);
  const [perso, setPerso] = useState<ChoixMesure | null>(null);
  const cadre = choix ? `${choix.mesure}${choix.pub}` : '';
  const src = useMemo(() => (cadre === '' || cadre === 'falsefalse' ? null : adresseDuCadre(page, cadre)), [cadre, page]);
  useEffect(() => {
    const sans = adresseSansArrivee(window.location.href);
    if (sans !== null) window.history.replaceState(null, '', sans);
  }, []);
  if (choix === undefined) return null;

  const aPoser = choix === null && arriveeCourante().accord === null && (page !== '/login' || arriveeCourante().depuisNosSites);
  const decider = (c: ChoixMesure): void => { ecrireChoix(c); setRouverte(false); setPerso(null); };
  const usages = [
    ['mesure', t('Mesure d’audience : Google Analytics compte les visites et les étapes de l’inscription.', 'Audience measurement: Google Analytics counts visits and sign-up steps.')],
    ['pub', t('Publicité : le pixel de Meta suit ces pages. Meta reçoit aussi votre inscription, la connexion de votre premier numéro WhatsApp et votre premier paiement, avec votre adresse e-mail sous une forme non lisible. Cela sert à mesurer nos publicités, à vous les montrer et à les montrer à des personnes au profil proche.', 'Advertising: the Meta pixel follows these pages. Meta also receives your sign-up, the connection of your first WhatsApp number and your first payment, with your e-mail address in an unreadable form. This serves to measure our ads, show them to you and to people with a similar profile.')],
  ] as const;

  return (
    <>
      {src !== null && (
        <iframe key={src} data-mesure src={src} title={t('Mesure d’audience', 'Audience measurement')} referrerPolicy="no-referrer" aria-hidden tabIndex={-1} className="absolute h-0 w-0 border-0" />
      )}
      {aPoser || rouverte ? (
        <section aria-label="Cookies" data-testid="question-mesure" className="sticky bottom-0 z-40 border-t border-ink-200 bg-white px-4 py-2 text-xs text-ink-700">
          <div className="mx-auto flex max-w-formulaire flex-wrap items-center gap-x-4 gap-y-2">
            <p className="grow basis-60">
              {t('Cookies de Google et Meta : audience, inscription et publicités ciblées.', 'Google and Meta cookies: audience, sign-up and targeted ads.')}{' '}
              {perso === null && (
                <button type="button" className={LIEN} onClick={() => setPerso(choix ?? { mesure: false, pub: false })}>{t('Personnaliser', 'Customize')}</button>
              )}
            </p>
            {perso !== null && (
              <div className="flex basis-full flex-col gap-2">
                {usages.map(([cle, texte]) => (
                  <label key={cle} className="flex items-start gap-2">
                    <input type="checkbox" className="mt-0.5" checked={perso[cle]} onChange={(e) => setPerso({ ...perso, [cle]: e.target.checked })} />
                    <span>{texte}</span>
                  </label>
                ))}
                <p>
                  {t('Vous pouvez changer d’avis à tout moment.', 'You can change your mind at any time.')}{' '}
                  <a
                    href={locale === 'en' ? 'https://www.messagingme.fr/en/politique-de-cookies-ue-messaging-me/' : 'https://www.messagingme.fr/politique-de-cookies-ue-messaging-me/'}
                    target="_blank" rel="noopener noreferrer" className={LIEN}
                  >
                    {t('Politique de cookies', 'Cookie policy')}
                  </a>
                </p>
                <button type="button" className={`self-start ${LIEN}`} onClick={() => decider(perso)}>{t('Enregistrer mes choix', 'Save my choices')}</button>
              </div>
            )}
            <div className="flex grow gap-2">
              <Bouton type="button" variante="secondaire" taille="petite" className="grow" onClick={() => decider({ mesure: false, pub: false })}>{t('Tout refuser', 'Decline all')}</Bouton>
              <Bouton type="button" variante="principal" taille="petite" className="grow" onClick={() => decider({ mesure: true, pub: true })}>{t('Tout accepter', 'Accept all')}</Bouton>
            </div>
          </div>
        </section>
      ) : choix !== null && (
        <p className="pb-4 text-center text-xs text-ink-500">
          <button type="button" data-testid="gerer-cookies" className="hover:underline" onClick={() => setRouverte(true)}>{t('Gérer les cookies', 'Manage cookies')}</button>
        </p>
      )}
    </>
  );
}
