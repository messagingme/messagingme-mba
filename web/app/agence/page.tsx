'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bouton, classesBouton } from '@/components/Bouton';
import { BoutonPdf } from '@/components/BoutonPdf';
import { CoquilleAgence } from '@/components/CoquilleAgence';
import { FacturesEspace } from '@/components/FacturesEspace';
import { HistoriqueAgence } from '@/components/HistoriqueAgence';
import { MbaNotice } from '@/components/MbaNotice';
import { OngletCreditIA } from '@/components/OngletCreditIA';
import { OptionsAgence } from '@/components/OptionsAgence';
import { Squelette } from '@/components/Squelette';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { lireAgence, ouvrirAgence, payerAgence, portailAgence, type AbonnementAgence, type LigneDuCompte, type PrixAgence, type VueAgence } from '@/lib/api/agence';
import { downloadCsv, toCsv } from '@/lib/csv';
import { dayLabel } from '@/lib/day';
import { titreVendu } from '@/lib/historique-agence';
import { ApiError, erreurDeChargement } from '@/lib/http';
import { useLocale, useT } from '@/lib/i18n';
import { balise } from '@/lib/locale';
import type { Session } from '@/lib/session';
import { cardCls } from '@/lib/ui';
import { useChargement } from '@/lib/use-chargement';
import { relireOffre } from '@/lib/use-offre';

/**
 * DEVENIR UNE AGENCE (0380), sans payer (0384) : un clic ouvre l'espace d'agence. Ouvert, c'est son onglet « Facturation » : sa
 * carte (la page se relit seule le temps que Stripe confirme), ce que coûte chacun de ses clients et jusqu'à quand il est payé, ses options, ses
 * factures, tout ce qui s'est passé sur son compte, puis le Crédit IA qui paie leur IA. Le compte, les factures et l'historique s'exportent.
 * Suspendue par un impayé, l'agence règle ou reprend ici.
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
  const router = useRouter();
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
  const carteRequise = vue?.agence?.carteRequise === true;
  /** Ce que la carte débloque l'est : le webhook de Stripe est passé. */
  const enRegle = ouverte && !carteRequise;
  const attend = retour === 'recu' && vue !== null && !enRegle && relectures < RELECTURES_MAX;
  useEffect(() => {
    if (!attend) return;
    const m = setTimeout(() => {
      // Une relecture manquée n'arrête pas l'attente : la suivante repart.
      charger().catch(() => {}).finally(() => setRelectures((n) => n + 1));
    }, RELECTURE_MS);
    return () => clearTimeout(m);
  }, [attend, relectures, charger]);
  // Une agence suspendue vient de se rouvrir : la coquille relit l'offre, ses onglets reviennent.
  useEffect(() => {
    if (retour === 'recu' && enRegle) void relireOffre(tenantId);
  }, [retour, enRegle, tenantId]);

  async function ouvrir(): Promise<void> {
    setEnCours(true);
    setErreur(null);
    try {
      await ouvrirAgence(tenantId);
      await relireOffre(tenantId);
      router.push('/clients');
    } catch (err) {
      setErreur(err instanceof ApiError ? err.message : erreurDeChargement(err, t));
      setEnCours(false);
    }
  }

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
              {t('Nous enregistrons votre carte, quelques secondes…', 'We are saving your card, a few seconds…')}
            </MbaNotice>
          )}
          {retour === 'recu' && !enRegle && !attend && (
            <MbaNotice kind="warning" testid="agence-attente-longue">
              {t('C’est plus long que prévu. Rechargez cette page dans quelques minutes : votre carte est chez Stripe, ne la donnez pas une seconde fois.',
                'This is taking longer than expected. Reload this page in a few minutes: Stripe has your card, do not enter it a second time.')}
            </MbaNotice>
          )}
          {retour === 'abandon' && !enRegle && (
            <MbaNotice kind="warning" testid="agence-abandon">{t('Votre carte n’est pas enregistrée. Rien n’a été débité.', 'Your card is not saved. Nothing was charged.')}</MbaNotice>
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
              {retour === 'recu' && enRegle && <MbaNotice kind="success" testid="agence-ouverte">{t('Votre carte est enregistrée : vous pouvez inviter vos clients.', 'Your card is saved: you can invite your clients.')}</MbaNotice>}
              {carteRequise && !attend && retour !== 'recu' && (vue.enVente ? <Carte prix={vue.prix} euros={euros} enCours={enCours} onClick={() => { void versStripe(payerAgence); }} /> : <Bientot />)}
              {/* Sa carte finie, ses clients encore payés le restent jusqu'à la fin de leur mois. */}
              {a && (vivant || a.lignes.length > 0) && <Compte a={a} euros={euros} jour={jour} />}
              <div className="flex flex-wrap gap-2">
                {retour === 'recu' && enRegle && <Link href="/clients" className={classesBouton('principal')} data-testid="agence-clients">{t('Aller à mes clients', 'Go to my clients')}</Link>}
                {a && vivant && <Portail enCours={enCours} onClick={() => { void versStripe(portailAgence); }} />}
                {/* Stripe a abandonné avant la date de coupure : l'agence est encore ouverte, elle se reprend tout de suite. */}
                {a && !vivant && !carteRequise && vue.enVente && !vue.refus && (
                  <Bouton enCours={enCours} disabled={enCours} onClick={() => { void versStripe(payerAgence); }} data-testid="agence-payer">
                    {t('Reprendre mon abonnement', 'Resume my subscription')}
                  </Bouton>
                )}
              </div>
              {a && vivant && (vue.options ?? []).length > 0 && (
                <OptionsAgence tenantId={tenantId} options={vue.options ?? []} euros={euros} jour={jour} relire={charger} />
              )}
              <FacturesEspace tenantId={tenantId} agence />
              <HistoriqueAgence tenantId={tenantId} euros={euros} />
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
                {vue.refus ? (
                  <>
                    <MbaNotice kind="warning" testid="agence-refus">{vue.refus.error}</MbaNotice>
                    {/* Son espace garde son numéro et sa formule : l'agence en a un à elle, avec la même adresse e-mail. */}
                    {(vue.refus.code === 'espace_occupe' || vue.refus.code === 'offre_manuelle') && (
                      <Link href="/signup?offre=agence" className={classesBouton('principal', 'grande')} data-testid="agence-nouvel-espace">
                        {t('Créer l’espace de mon agence', 'Create my agency’s workspace')}
                      </Link>
                    )}
                  </>
                ) : vue.agence ? (
                  <Bouton taille="grande" enCours={enCours} disabled={enCours} onClick={() => { void versStripe(payerAgence); }} data-testid="agence-payer">
                    {t('Reprendre mon abonnement', 'Resume my subscription')}
                  </Bouton>
                ) : (
                  <Bouton taille="grande" enCours={enCours} disabled={enCours} onClick={() => { void ouvrir(); }} data-testid="agence-ouvrir">
                    {t('Ouvrir mon agence, c’est gratuit', 'Open my agency, it’s free')}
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
      {t('Changer de carte', 'Change your card')}
    </Bouton>
  );
}

/** Une agence ouverte, sans carte : ce qu'elle débloque, et ce qui sera débité. */
function Carte({ prix, euros, enCours, onClick }: { prix: PrixAgence; euros: (centimes: number) => string; enCours: boolean; onClick: () => void }) {
  const t = useT();
  return (
    <div className={`${cardCls} space-y-4`} data-testid="agence-carte">
      <div>
        <h2 className="text-base font-semibold text-ink-900">{t('Votre carte', 'Your card')}</h2>
        <p className="mt-1 text-sm text-ink-700">
          {t('Elle vous permet d’inviter vos clients et de leur donner Solo ou Pro. Rien n’est débité aujourd’hui : un client se paie au mois, à partir du jour où son numéro WhatsApp est connecté. Tout mois entamé est dû.',
            'It lets you invite your clients and give them Solo or Pro. Nothing is charged today: a client is paid monthly, from the day their WhatsApp number is connected. Any month started is due.')}
        </p>
      </div>
      <Grille prix={prix} euros={euros} />
      <Bouton enCours={enCours} disabled={enCours} onClick={onClick} data-testid="agence-payer">{t('Enregistrer ma carte', 'Save my card')}</Bouton>
    </div>
  );
}

/** Ce que coûte un client, par formule : le premier au prix normal, les suivants moins cher. */
function Grille({ prix, euros }: { prix: PrixAgence; euros: (centimes: number) => string }) {
  const t = useT();
  const lignes: Array<[string, number, number]> = [['Free', 0, 0], ['Solo', prix.premier.solo, prix.solo], ['Pro', prix.premier.pro, prix.pro]];
  return (
    <table className="w-full max-w-md text-left text-sm" data-testid="agence-grille">
      <thead className="text-xs text-ink-500">
        <tr>
          <th className="py-2 font-medium">{t('Par client et par mois, HT', 'Per client and per month, excl. VAT')}</th>
          <th className="py-2 pl-4 text-right font-medium">{t('1er client', '1st client')}</th>
          <th className="py-2 pl-4 text-right font-medium">{t('Les suivants', 'The next ones')}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-ink-100 border-t border-ink-100">
        {lignes.map(([nom, premier, suivant]) => (
          <tr key={nom}>
            <th scope="row" className="py-2 font-medium text-ink-900">{nom}</th>
            <td className="py-2 pl-4 text-right tabular-nums text-ink-900">{euros(premier)}</td>
            <td className="py-2 pl-4 text-right tabular-nums text-ink-900">{euros(suivant)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Offre({ prix, euros }: { prix: PrixAgence; euros: (centimes: number) => string }) {
  const t = useT();
  return (
    <div className={`${cardCls} space-y-5`} data-testid="agence-offre">
      <div>
        <p className="text-2xl font-semibold text-ink-900">{t('Votre espace d’agence est gratuit', 'Your agency workspace is free')}</p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink-700">
          <li>{t('Tous vos clients au même endroit, pour vous et toute votre équipe.', 'All your clients in one place, for you and your whole team.')}</li>
          <li>{t('Votre nom, votre logo et votre couleur dans la console de vos clients.', 'Your name, your logo and your color in your clients’ console.')}</li>
          <li>{t('Vos clients créés en un clic, et vous entrez chez chacun.', 'Your clients created in one click, and you can enter each workspace.')}</li>
        </ul>
      </div>
      <Grille prix={prix} euros={euros} />
      <p className="text-sm text-ink-500">
        {t('Un client n’est facturé qu’une fois son numéro WhatsApp connecté. Tout mois entamé est dû. Vous fixez vous-même vos prix. 20 clients en Free au plus.',
          'A client is only billed once their WhatsApp number is connected. Any month started is due. You set your own prices. 20 clients on Free at most.')}
      </p>
    </div>
  );
}

/**
 * CE QUE PAIE L'AGENCE, ligne par ligne : chaque client, chaque ligne de crédit et chaque option a son mois, son prix et sa date.
 * 🔴 Les prix et le total viennent du serveur (`compteDeLAgence`) : l'écran n'additionne rien.
 */
function Compte({ a, euros, jour }: { a: AbonnementAgence; euros: (centimes: number) => string; jour: (iso: string) => string }) {
  const t = useT();
  const lignes = a.lignes;
  const nom = (l: LigneDuCompte): string => (l.clientId === null ? titreVendu(l, t) : l.nom ?? t('Ancien client', 'Former client'));
  const quoi = (l: LigneDuCompte): string => (l.objet === 'client' ? titreVendu({ objet: l.objet, formule: l.formule }, t) : l.objet === 'ligne' ? titreVendu(l, t) : t('Option', 'Option'));
  const suite = (l: LigneDuCompte): string => (l.arretee
    ? l.payeJusquAu === null ? t('Arrêt demandé', 'Stop requested') : t(`S’arrête le ${jour(l.payeJusquAu)}`, `Stops on ${jour(l.payeJusquAu)}`)
    : l.payeJusquAu === null ? t('Première facture dans les heures qui viennent', 'First invoice in the next few hours') : jour(l.payeJusquAu));
  const entetes = [t('Client', 'Client'), t('Formule', 'Plan'), t('Prochaine facture', 'Next invoice'), t('Par mois, HT', 'Per month, excl. VAT')];

  function exporter(): void {
    downloadCsv(`${t('abonnements-agence', 'agency-subscriptions')}-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv([...entetes.slice(0, 3), `${entetes[3]} (EUR)`], lignes.map((l) => [nom(l), quoi(l), suite(l), (l.centimes / 100).toFixed(2)])));
  }

  return (
    <section id="agence-compte" className={cardCls} data-testid="agence-abonnement">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-base font-semibold text-ink-900">{t('Ce que vous payez', 'What you pay')}</h2>
        {lignes.length > 0 && (
          <div className="sans-impression flex gap-2">
            <Bouton variante="secondaire" taille="petite" onClick={exporter} data-testid="mois-csv">CSV</Bouton>
            <BoutonPdf zone="agence-compte" />
          </div>
        )}
      </div>
      {lignes.length > 0 && (
        <table className="mt-3 w-full text-left text-sm" data-testid="agence-mois">
          <thead className="text-xs text-ink-500">
            <tr>{entetes.map((e, i) => <th key={e} className={`py-2 font-medium ${i === 3 ? 'text-right' : 'pr-4'}`}>{e}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-ink-100 border-t border-ink-100">
            {lignes.map((l) => (
              <tr key={`${l.objet}:${l.clientId ?? ''}`} className={l.arretee ? 'text-ink-500' : 'text-ink-700'} data-testid={`compte-${l.objet}${l.clientId === null ? '' : `-${l.clientId}`}`}>
                <th scope="row" className={`py-2 pr-4 ${l.arretee ? 'font-normal' : 'font-medium text-ink-900'}`}>
                  {nom(l)}
                  {l.premier && !l.arretee && <span className="ml-2 text-xs font-normal text-ink-500">{t('premier client, prix normal', 'first client, normal price')}</span>}
                </th>
                <td className="py-2 pr-4">{quoi(l)}</td>
                <td className="py-2 pr-4">{suite(l)}</td>
                <td className={`py-2 text-right tabular-nums ${l.arretee ? '' : 'text-ink-900'}`}>{euros(l.centimes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-3 flex justify-between gap-4 border-t border-ink-100 pt-3 text-sm font-semibold text-ink-900">
        <span>{t('Total par mois, HT', 'Total per month, excl. VAT')}</span>
        <span className="tabular-nums" data-testid="agence-total">{euros(a.totalCentimes)}</span>
      </p>
      {(a.finPrevueLe !== null || lignes.length === 0) && (
        <p className="mt-3 text-sm text-ink-700">
          {a.finPrevueLe !== null
            ? t(`Votre abonnement s’arrête le ${jour(a.finPrevueLe)} : vos clients passeront en Free.`, `Your subscription ends on ${jour(a.finPrevueLe)}: your clients will move to Free.`)
            : t('Aucun client à payer pour l’instant.', 'No client to pay for yet.')}
        </p>
      )}
      <p className="mt-3 text-sm text-ink-500" data-testid="agence-regle">
        {t('Chaque client a son mois : pris le 10 avril, il est payé jusqu’au 10 mai, puis renouvelé à cette date. Arrêté avant, il garde sa formule jusqu’au 10 mai. Tout mois entamé est dû.',
          'Each client has their own month: taken on April 10, they are paid until May 10, then renewed on that date. Stopped earlier, they keep their plan until May 10. Any month started is due.')}
      </p>
    </section>
  );
}
