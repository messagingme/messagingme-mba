'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bouton, classesBouton } from '@/components/Bouton';
import { CoquilleAgence } from '@/components/CoquilleAgence';
import { MbaNotice } from '@/components/MbaNotice';
import { OngletCreditIA } from '@/components/OngletCreditIA';
import { Squelette } from '@/components/Squelette';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { lireAgence, payerAgence, portailAgence, type AbonnementAgence, type VueAgence } from '@/lib/api/agence';
import { dayLabel } from '@/lib/day';
import { ApiError, erreurDeChargement } from '@/lib/http';
import { useLocale, useT } from '@/lib/i18n';
import { balise } from '@/lib/locale';
import type { Session } from '@/lib/session';
import { cardCls } from '@/lib/ui';
import { useChargement } from '@/lib/use-chargement';
import { relireOffre } from '@/lib/use-offre';

/**
 * DEVENIR UNE AGENCE (0380) : l'espace paie son abonnement et ses clients s'ouvrent, sans nous. Trois états : payer, attendre
 * le paiement que Stripe confirme (la page se relit seule), puis l'abonnement en cours. Suspendue par un impayé, l'agence
 * règle ou reprend ici. Ouverte, c'est son onglet « Facturation » : l'abonnement, puis le Crédit IA qui paie l'IA de ses clients.
 */
export default function AgencePage() {
  return <CoquilleAgence onglet="facturation">{(session) => <Agence session={session} />}</CoquilleAgence>;
}

/** Le webhook de Stripe arrive en quelques secondes : relu toutes les 3 s pendant deux minutes, puis on le dit. */
const RELECTURE_MS = 3_000;
const RELECTURES_MAX = 40;

function retourDuPaiement(): 'recu' | 'abandon' | null {
  if (typeof window === 'undefined') return null;
  const r = new URLSearchParams(window.location.search).get('paiement');
  return r === 'recu' || r === 'abandon' ? r : null;
}

function Agence({ session }: { session: Session }) {
  const t = useT();
  const { locale } = useLocale();
  const tenantId = session.tenantId;
  const [vue, setVue] = useState<VueAgence | null>(null);
  const [indisponible, setIndisponible] = useState(false);
  const [retour] = useState(retourDuPaiement);
  const [relectures, setRelectures] = useState(0);
  const [enCours, setEnCours] = useState(false);

  const charger = useCallback(async () => {
    try {
      setVue(await lireAgence(tenantId));
    } catch (err) {
      // La console part avant l'API : la route n'existe pas encore.
      if (!(err instanceof ApiError && err.status === 404)) throw err;
      setIndisponible(true);
    }
  }, [tenantId]);
  const { erreur, setErreur } = useChargement(charger);

  const ouverte = vue !== null && vue.agence !== null && !vue.agence.suspendue;
  const attend = retour === 'recu' && vue !== null && !ouverte && relectures < RELECTURES_MAX;
  useEffect(() => {
    if (!attend) return;
    const m = setTimeout(() => {
      // Une relecture manquée n'arrête pas l'attente : la suivante repart.
      charger().catch(() => {}).finally(() => setRelectures((n) => n + 1));
    }, RELECTURE_MS);
    return () => clearTimeout(m);
  }, [attend, relectures, charger]);
  // L'agence vient de s'ouvrir : la coquille relit l'offre, ses onglets apparaissent.
  useEffect(() => {
    if (retour === 'recu' && ouverte) void relireOffre(tenantId);
  }, [retour, ouverte, tenantId]);

  async function versStripe(ouvrir: (tenantId: string) => Promise<{ url: string }>): Promise<void> {
    setEnCours(true);
    setErreur(null);
    try {
      window.location.assign((await ouvrir(tenantId)).url);
    } catch (err) {
      setErreur(err instanceof ApiError ? err.message : erreurDeChargement(err, t));
      setEnCours(false);
    }
  }

  const euros = (centimes: number): string =>
    new Intl.NumberFormat(balise(locale), { style: 'currency', currency: 'EUR', maximumFractionDigits: centimes % 100 === 0 ? 0 : 2 }).format(centimes / 100);
  const jour = (iso: string): string => dayLabel(iso, locale);
  const a = vue?.abonnement ?? null;
  const vivant = a !== null && a.statut !== 'resilie';

  return (
    <div className="mx-auto max-w-liste space-y-5">
      <div>
        <TitrePage>{vue?.agence ? t('Facturation', 'Billing') : t('Ouvrir mon agence', 'Open my agency')}</TitrePage>
        {!vue?.agence && <IntroPage>
          {t('Vos clients ont chacun leur espace WhatsApp, à votre nom et à vos couleurs. Vous les créez, vous les gérez, vous leur facturez ce que vous voulez.',
            'Each of your clients has their own WhatsApp workspace, under your name and in your colors. You create them, you manage them, you charge them what you want.')}
        </IntroPage>}
      </div>
      {erreur && <MbaNotice kind="error" testid="agence-erreur">{erreur}</MbaNotice>}
      {indisponible ? <Bientot /> : vue === null ? (!erreur && <Squelette forme="carte" />) : (
        <>
          {attend && (
            <MbaNotice kind="success" testid="agence-attente">
              {t('Paiement reçu. Nous ouvrons votre agence, quelques secondes…', 'Payment received. We are opening your agency, a few seconds…')}
            </MbaNotice>
          )}
          {retour === 'recu' && !ouverte && !attend && (
            <MbaNotice kind="warning" testid="agence-attente-longue">
              {t('L’ouverture prend plus longtemps que prévu. Rechargez cette page dans quelques minutes : votre paiement est enregistré, ne payez pas une seconde fois.',
                'Opening is taking longer than expected. Reload this page in a few minutes: your payment is recorded, do not pay a second time.')}
            </MbaNotice>
          )}
          {retour === 'abandon' && !ouverte && (
            <MbaNotice kind="warning" testid="agence-abandon">{t('Le paiement n’a pas été fait. Rien n’a été débité.', 'The payment was not made. Nothing was charged.')}</MbaNotice>
          )}
          {a?.coupureLe && (vivant || ouverte) && (
            <MbaNotice kind="error" testid="agence-impaye">
              {vue.agence?.suspendue
                ? t('Votre abonnement n’est pas payé : les espaces de vos clients sont en Free. Réglez votre facture, ils retrouvent leur formule.',
                  'Your subscription is unpaid: your clients’ workspaces are on Free. Pay your invoice and they get their plans back.')
                : t(`Votre dernier paiement a échoué. Sans règlement, les espaces de vos clients passent en Free le ${jour(a.coupureLe)}.`,
                  `Your last payment failed. Without payment, your clients’ workspaces move to Free on ${jour(a.coupureLe)}.`)}
            </MbaNotice>
          )}
          {ouverte ? (
            <>
              {retour === 'recu' && <MbaNotice kind="success" testid="agence-ouverte">{t('Votre agence est ouverte.', 'Your agency is open.')}</MbaNotice>}
              {a && vivant && <Abonnement a={a} prix={vue.prix} euros={euros} jour={jour} />}
              <div className="flex flex-wrap gap-2">
                {retour === 'recu' && <Link href="/clients" className={classesBouton('principal')} data-testid="agence-clients">{t('Aller à mes clients', 'Go to my clients')}</Link>}
                {a && vivant && <Portail enCours={enCours} onClick={() => { void versStripe(portailAgence); }} />}
                {/* Stripe a abandonné avant la date de coupure : l'agence est encore ouverte, elle se reprend tout de suite. */}
                {a && !vivant && vue.enVente && !vue.refus && (
                  <Bouton enCours={enCours} disabled={enCours} onClick={() => { void versStripe(payerAgence); }} data-testid="agence-payer">
                    {t('Reprendre mon abonnement', 'Resume my subscription')}
                  </Bouton>
                )}
              </div>
              {/* `useSearchParams` impose une frontière Suspense au build (règle de Next 15). */}
              <section id="credit" className="space-y-3 pt-2">
                <h2 className="text-base font-semibold text-ink-900">{t('Crédit IA', 'AI credit')}</h2>
                <Suspense fallback={null}><OngletCreditIA session={session} agence /></Suspense>
              </section>
            </>
          ) : attend || (retour === 'recu' && !vivant) ? null : vue.agence?.parNous ? (
            <MbaNotice kind="warning" testid="agence-suspendue">{t('Votre compte agence est suspendu. Écrivez-nous depuis le Support.', 'Your agency account is suspended. Write to us from Support.')}</MbaNotice>
          ) : vivant ? <Portail enCours={enCours} onClick={() => { void versStripe(portailAgence); }} />
            : !vue.enVente ? <Bientot /> : (
              <>
                <Offre prix={vue.prix} euros={euros} />
                {vue.refus ? <MbaNotice kind="warning" testid="agence-refus">{vue.refus.error}</MbaNotice> : (
                  <Bouton taille="grande" enCours={enCours} disabled={enCours} onClick={() => { void versStripe(payerAgence); }} data-testid="agence-payer">
                    {vue.agence ? t('Reprendre mon abonnement', 'Resume my subscription') : t('Payer et ouvrir mon agence', 'Pay and open my agency')}
                  </Bouton>
                )}
              </>
            )}
        </>
      )}
    </div>
  );
}

function Bientot() {
  const t = useT();
  return <p className={`${cardCls} text-sm text-ink-500`} data-testid="agence-bientot">{t('L’offre agence arrive bientôt.', 'The agency plan is coming soon.')}</p>;
}

function Portail({ enCours, onClick }: { enCours: boolean; onClick: () => void }) {
  const t = useT();
  return (
    <Bouton variante="secondaire" enCours={enCours} disabled={enCours} onClick={onClick} data-testid="agence-portail">
      {t('Carte, factures et résiliation', 'Card, invoices and cancellation')}
    </Bouton>
  );
}

function Offre({ prix, euros }: { prix: VueAgence['prix']; euros: (centimes: number) => string }) {
  const t = useT();
  const clients: Array<[string, string, string]> = [
    [t('Free', 'Free'), t('0 €', '€0'), t('Il pilote son espace depuis Claude. 20 clients au plus.', 'They run their workspace from Claude. 20 clients at most.')],
    ['Solo', euros(prix.solo), t('La console, pour une personne.', 'The console, for one person.')],
    ['Pro', euros(prix.pro), t('La console, pour une équipe.', 'The console, for a team.')],
  ];
  return (
    <div className={`${cardCls} space-y-5`} data-testid="agence-offre">
      <div>
        <p className="text-2xl font-semibold text-ink-900">
          {euros(prix.agence)} <span className="text-sm font-normal text-ink-500">{t('HT par mois', 'per month, excl. VAT')}</span>
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink-700">
          <li>{t('Votre propre espace, avec toute la formule Pro.', 'Your own workspace, with the full Pro plan.')}</li>
          <li>{t('Votre nom, votre logo et votre couleur dans la console de vos clients.', 'Your name, your logo and your color in your clients’ console.')}</li>
          <li>{t('Vos clients créés en un clic, et vous entrez chez chacun.', 'Your clients created in one click, and you can enter each workspace.')}</li>
        </ul>
      </div>
      <div>
        <p className="text-sm font-medium text-ink-900">{t('Puis, par client et par mois, HT :', 'Then, per client and per month, excl. VAT:')}</p>
        <dl className="mt-2 divide-y divide-ink-100 text-sm">
          {clients.map(([nom, montant, detail]) => (
            <div key={nom} className="flex flex-wrap items-baseline gap-x-3 py-2">
              <dt className="w-14 font-medium text-ink-900">{nom}</dt>
              <dd className="w-16 tabular-nums text-ink-900">{montant}</dd>
              <dd className="min-w-[12rem] flex-1 text-ink-500">{detail}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-sm text-ink-500">
          {t('Un client n’est facturé qu’une fois son numéro WhatsApp connecté. Vous fixez vous-même vos prix.', 'A client is only billed once their WhatsApp number is connected. You set your own prices.')}
        </p>
      </div>
    </div>
  );
}

function Abonnement({ a, prix, euros, jour }: {
  a: AbonnementAgence; prix: VueAgence['prix']; euros: (centimes: number) => string; jour: (iso: string) => string;
}) {
  const t = useT();
  const lignes: Array<[string, number]> = [
    [t('Abonnement agence', 'Agency subscription'), prix.agence],
    ...(a.solo > 0 ? [[t(`Clients en Solo : ${a.solo}`, `Clients on Solo: ${a.solo}`), a.solo * prix.solo] as [string, number]] : []),
    ...(a.pro > 0 ? [[t(`Clients en Pro : ${a.pro}`, `Clients on Pro: ${a.pro}`), a.pro * prix.pro] as [string, number]] : []),
  ];
  return (
    <div className={cardCls} data-testid="agence-abonnement">
      <dl className="space-y-1 text-sm text-ink-700">
        {lignes.map(([nom, montant]) => (
          <div key={nom} className="flex justify-between gap-4"><dt>{nom}</dt><dd className="tabular-nums">{euros(montant)}</dd></div>
        ))}
        <div className="flex justify-between gap-4 border-t border-ink-100 pt-2 font-semibold text-ink-900">
          <dt>{t('Par mois, HT', 'Per month, excl. VAT')}</dt><dd className="tabular-nums" data-testid="agence-total">{euros(a.totalCentimes)}</dd>
        </div>
      </dl>
      <p className="mt-3 text-sm text-ink-500">
        {a.finPrevueLe !== null
          ? t(`Votre abonnement s’arrête le ${jour(a.finPrevueLe)}.`, `Your subscription ends on ${jour(a.finPrevueLe)}.`)
          : a.periodeFin !== null && t(`Prochaine facture le ${jour(a.periodeFin)}.`, `Next invoice on ${jour(a.periodeFin)}.`)}
        {' '}{t('Un client connecté en cours de mois est compté au prorata sur la facture suivante.', 'A client connected during the month is prorated on the next invoice.')}
      </p>
    </div>
  );
}
