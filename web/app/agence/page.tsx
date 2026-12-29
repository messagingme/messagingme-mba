'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bouton, classesBouton } from '@/components/Bouton';
import { BoutonPdf } from '@/components/BoutonPdf';
import { CoquilleAgence } from '@/components/CoquilleAgence';
import { CoutsAgence } from '@/components/CoutsAgence';
import { CreditAgence } from '@/components/CreditAgence';
import { FacturesEspace } from '@/components/FacturesEspace';
import { MbaNotice } from '@/components/MbaNotice';
import { OptionsAgence } from '@/components/OptionsAgence';
import { Squelette } from '@/components/Squelette';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { achatArriveDepuis, getMouvementsCredit, lireDepartPaiement, oublierDepartPaiement, seuilDuRetour, type LigneCredit } from '@/lib/api-credit';
import { lireAgence, ouvrirAgence, type CompteAgence, type LigneDuCompte, type PrixAgence, type VueAgence } from '@/lib/api/agence';
import { downloadCsv, toCsv } from '@/lib/csv';
import { dateLongue } from '@/lib/day';
import { eurosCentimes } from '@/lib/format';
import { titreVendu } from '@/lib/historique-agence';
import { ApiError, erreurDeChargement } from '@/lib/http';
import { useLocale, useT } from '@/lib/i18n';
import type { Session } from '@/lib/session';
import { cardCls } from '@/lib/ui';
import { useChargement } from '@/lib/use-chargement';
import { relireOffre } from '@/lib/use-offre';

/**
 * DEVENIR UNE AGENCE (0380), sans payer (0384) : un clic ouvre l'espace d'agence. Ouvert, c'est son onglet « Facturation » : son crédit
 * prépayé (0389) et sa recharge, ce que coûte chacun de ses clients et jusqu'à quand il est payé, ses options, ses factures, puis la
 * recherche dans ses coûts, IA comprise, et dans tout ce qui s'est passé sur son compte. Chaque tableau s'exporte.
 */
export default function AgencePage() {
  return <CoquilleAgence onglet="facturation">{(session) => <Agence session={session} />}</CoquilleAgence>;
}

/** Le webhook de Stripe crédite en quelques secondes, et le débit suit dans la minute : relus toutes les 3 s pendant deux minutes. */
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
  const [mouvements, setMouvements] = useState<LigneCredit[]>([]);
  const [indisponible, setIndisponible] = useState(false);
  const [retour] = useState(retourDuPaiement);
  // À partir de quand un achat est celui de CE paiement (`achatArriveDepuis`) : retenu une fois, au retour de Stripe.
  const [seuil] = useState(() => seuilDuRetour(lireDepartPaiement(), Date.now()));
  const [relectures, setRelectures] = useState(0);
  const [enCours, setEnCours] = useState(false);

  const charger = useCallback(async () => {
    try {
      const [v, m] = await Promise.all([lireAgence(tenantId), getMouvementsCredit(tenantId).catch(() => [])]);
      setVue(v);
      setMouvements(m);
    } catch (err) {
      // La console part avant l'API : la route n'existe pas encore.
      if (!(err instanceof ApiError && err.status === 404)) throw err;
      setIndisponible(true);
    }
  }, [tenantId]);
  const { erreur, setErreur } = useChargement(charger);

  const compte = vue?.compte ?? null;
  const arrive = retour === 'recu' && achatArriveDepuis(mouvements, seuil);
  const debitAttendu = compte !== null && compte.lignes.some((l) => l.sansCredit || (l.payeJusquAu === null && !l.arretee));
  const relit = retour === 'recu' && vue !== null && (!arrive || debitAttendu) && relectures < RELECTURES_MAX;
  useEffect(() => {
    if (!relit) return;
    const m = setTimeout(() => {
      // Une relecture manquée n'arrête pas l'attente : la suivante repart.
      charger().catch(() => {}).finally(() => setRelectures((n) => n + 1));
    }, RELECTURE_MS);
    return () => clearTimeout(m);
  }, [relit, relectures, charger]);
  useEffect(() => { if (arrive) oublierDepartPaiement(); }, [arrive]);

  async function ouvrir(): Promise<void> {
    setEnCours(true);
    setErreur(null);
    try {
      await ouvrirAgence(tenantId);
      await relireOffre(tenantId);
      router.push('/clients');
    } catch (err) {
      setErreur(erreurDeChargement(err, t));
      setEnCours(false);
    }
  }

  const euros = (centimes: number): string => eurosCentimes(centimes, locale);
  const jour = (iso: string): string => dateLongue(iso, locale);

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
      {indisponible ? <Bientot /> : vue === null ? (!erreur && <Squelette forme="carte" />) : vue.agence ? (
        <>
          {vue.agence.suspendue && (
            <MbaNotice kind="warning" testid="agence-suspendue">
              {t('Votre compte agence est suspendu : vos clients sont en Free et rien n’est débité. Écrivez-nous depuis le Support.', 'Your agency account is suspended: your clients are on Free and nothing is charged. Write to us from Support.')}
            </MbaNotice>
          )}
          {arrive && <MbaNotice kind="success" testid="agence-recharge-recue">{t('Votre crédit est rechargé. Stripe vous envoie la facture par e-mail.', 'Your credit is topped up. Stripe emails you the invoice.')}</MbaNotice>}
          {retour === 'recu' && !arrive && (relit ? (
            <MbaNotice kind="success" testid="agence-attente">{t('Paiement reçu : votre crédit arrive dans quelques secondes.', 'Payment received: your credit arrives in a few seconds.')}</MbaNotice>
          ) : (
            <MbaNotice kind="warning" testid="agence-attente-longue">
              {t('C’est plus long que prévu. Rechargez cette page dans quelques minutes, sans payer une seconde fois.', 'This is taking longer than expected. Reload this page in a few minutes, without paying a second time.')}
            </MbaNotice>
          ))}
          {retour === 'abandon' && <MbaNotice kind="warning" testid="agence-abandon">{t('Paiement abandonné : rien n’a été débité.', 'Payment cancelled: nothing was charged.')}</MbaNotice>}
          {compte && !vue.agence.suspendue && <CreditAgence tenantId={tenantId} compte={compte} prix={vue.prix} euros={euros} jour={jour} />}
          {compte && (compte.lignes.length > 0 ? <Compte compte={compte} euros={euros} jour={jour} /> : <div className={cardCls}><Grille prix={vue.prix} euros={euros} /></div>)}
          {!vue.agence.suspendue && (vue.options ?? []).length > 0 && (
            <OptionsAgence tenantId={tenantId} options={vue.options ?? []} euros={euros} jour={jour} relire={charger} />
          )}
          {/* La recharge arrivée, sa facture l'est aussi : la liste se relit. Les coûts et l'historique suivent le crédit et les options. */}
          <FacturesEspace key={`factures-${String(arrive)}`} tenantId={tenantId} agence />
          <CoutsAgence tenantId={tenantId} euros={euros} version={JSON.stringify([compte?.soldeCentimes, (vue.options ?? []).map((o) => o.prise)])} />
        </>
      ) : !vue.enVente ? <Bientot /> : (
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
          ) : (
            <Bouton taille="grande" enCours={enCours} disabled={enCours} onClick={() => { void ouvrir(); }} data-testid="agence-ouvrir">
              {t('Ouvrir mon agence, c’est gratuit', 'Open my agency, it’s free')}
            </Bouton>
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
        {t(`Vous chargez un crédit, du montant que vous voulez, et le prix de vos clients s’en déduit chaque mois : ${euros(prix.premier.solo)} suffisent pour démarrer le premier en Solo, et jusqu’à 20 clients sont gratuits en Free. Rien n’est débité tant que le numéro WhatsApp d’un client n’est pas connecté. Vous fixez vos prix, et vous arrêtez quand vous voulez, sans engagement.`,
          `You top up a credit, for the amount you want, and your clients’ price is taken from it every month: ${euros(prix.premier.solo)} is enough to start the first one on Solo, and up to 20 clients are free on Free. Nothing is charged until a client’s WhatsApp number is connected. You set your own prices, and you stop whenever you want, with no commitment.`)}
      </p>
    </div>
  );
}

/**
 * CE QUE PAIE L'AGENCE, ligne par ligne : chaque client, chaque ligne de crédit et chaque option a son mois, son prix et sa date.
 * 🔴 Les prix et le total viennent du serveur (`compteDeLAgence`) : l'écran n'additionne rien.
 */
function Compte({ compte, euros, jour }: { compte: CompteAgence; euros: (centimes: number) => string; jour: (iso: string) => string }) {
  const t = useT();
  const { lignes } = compte;
  const nom = (l: LigneDuCompte): string => (l.clientId === null ? titreVendu(l, t) : l.nom ?? t('Ancien client', 'Former client'));
  const quoi = (l: LigneDuCompte): string => (l.objet === 'client' ? titreVendu({ objet: l.objet, formule: l.formule }, t) : l.objet === 'ligne' ? titreVendu(l, t) : t('Option', 'Option'));
  const suite = (l: LigneDuCompte): string => (l.sansCredit ? t('Crédit insuffisant, reprend à la recharge', 'Credit too low, resumes on top-up')
    : l.payeJusquAu === null ? t('Dans la minute', 'Within a minute')
    : l.arretee ? t(`S’arrête le ${jour(l.payeJusquAu)}`, `Stops on ${jour(l.payeJusquAu)}`) : jour(l.payeJusquAu));
  const entetes = [t('Client', 'Client'), t('Formule', 'Plan'), t('Prochain débit', 'Next charge'), t('Par mois, HT', 'Per month, excl. VAT')];

  function exporter(): void {
    downloadCsv(`${t('clients-agence', 'agency-clients')}-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv([...entetes.slice(0, 3), `${entetes[3]} (EUR)`], lignes.map((l) => [nom(l), quoi(l), suite(l), (l.centimes / 100).toFixed(2)])));
  }

  return (
    <section id="agence-compte" className={cardCls} data-testid="agence-compte">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-base font-semibold text-ink-900">{t('Ce que vous payez', 'What you pay')}</h2>
        <div className="sans-impression flex gap-2">
          <Bouton variante="secondaire" taille="petite" onClick={exporter} data-testid="mois-csv">CSV</Bouton>
          <BoutonPdf zone="agence-compte" />
        </div>
      </div>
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
              <td className={`py-2 pr-4 ${l.sansCredit ? 'text-danger-700' : ''}`}>{suite(l)}</td>
              <td className={`py-2 text-right tabular-nums ${l.arretee ? '' : 'text-ink-900'}`}>{euros(l.centimes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 flex justify-between gap-4 border-t border-ink-100 pt-3 text-sm font-semibold text-ink-900">
        <span>{t('Total par mois, HT', 'Total per month, excl. VAT')}</span>
        <span className="tabular-nums" data-testid="agence-total">{euros(compte.totalCentimes)}</span>
      </p>
      <p className="mt-3 text-sm text-ink-500" data-testid="agence-regle">
        {t('Chaque client a son mois : pris le 10 avril, il est débité de votre crédit pour tout le mois, puis de nouveau le 10 mai. Arrêté avant, il garde sa formule jusqu’au 10 mai. Tout mois entamé est dû. Si le crédit manque ce jour-là, le client passe en Free et retrouve sa formule dès que vous rechargez.',
          'Each client has their own month: taken on April 10, they are charged to your credit for the whole month, then again on May 10. Stopped earlier, they keep their plan until May 10. Any month started is due. If the credit is short that day, the client moves to Free and gets their plan back as soon as you top up.')}
      </p>
    </section>
  );
}
