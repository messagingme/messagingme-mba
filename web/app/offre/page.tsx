'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import { Squelette } from '@/components/Squelette';
import { Icone } from '@/components/Icone';
import { Bouton, classesBouton } from '@/components/Bouton';
import { useConfirmation } from '@/components/Confirmation';
import { MbaTabs } from '@/components/MbaTabs';
import { OngletCreditIA } from '@/components/OngletCreditIA';
import { OngletCreditWhatsapp } from '@/components/OngletCreditWhatsapp';
import { AbonnementPro } from '@/components/AbonnementPro';
import { FacturesEspace } from '@/components/FacturesEspace';
import { AbonnementNumeroOffre } from '@/components/AbonnementNumeroOffre';
import { PacksContactsPro } from '@/components/PacksContactsPro';
import { SoloOffre } from '@/components/SoloOffre';
import { EssaiOffre } from '@/components/EssaiOffre';
import type { Session } from '@/lib/session';
import { useT } from '@/lib/i18n';
import { balise } from '@/lib/locale';
import { oublierOffre, relireOffre, useOffre } from '@/lib/use-offre';
import { changerSieges, demarrerEssai, payerPro, portailPro, rendreNumero } from '@/lib/api/offre';
import { ApiError, erreurDeChargement } from '@/lib/http';
import { CLE_SUITE, SUITE_DEMARRER, suiteApresPro } from '@/lib/demarrer';
import { fmtNum } from '@/lib/format';
import {
  FONCTIONS_OFFRE, NOMS_OFFRES, agenceDuMarchand, essaiEnCours, essaiOffert, libelleFonction, nomDeLOffre, offreQuiOuvre,
  type FonctionOffre, type LimitesOffre, type NomOffre, type VueOffre,
} from '@/lib/offre';
import { TESTID_CSM } from '@/lib/partage/cibles-console';
import { TARIFS_HT } from '@/lib/partage/devises';
import { ChoixDevise } from '@/components/ChoixDevise';
import { prixEn } from '@/lib/prix';

/**
 * L'OFFRE DE L'ESPACE (lot 6, tâche 7) : ce que l'espace consomme de ses limites, la grille des offres, et
 * « Passer en Pro ». Réservée aux administrateurs, comme le reste de Paramètres : hors de la Free, un agent ou un
 * manager ne déclenche aucun refus d'offre, et une Base n'a qu'un administrateur. La ROUTE, elle, se lit par tout membre :
 * la coquille en grise les menus de chacun.
 *
 * 🔴 LA GRILLE N'EST PAS RECOPIÉE ICI : elle arrive avec la vue de l'offre (`GET /tenants/:tenantId/offre`), lue dans la
 * seule définition du serveur (`src/offres/offres.ts`).
 *
 * Le Pro se paie sur la page de Stripe (livraison B1) : « Mensuel » ou « Annuel », aux prix que porte la vue. Tant qu'il
 * n'est pas en vente (`prixPro` nul : prix Stripe pas posés, ou API plus ancienne), « Passer en Pro » mène au Support,
 * sujet prérempli.
 *
 * 🔴 DEUX ONGLETS DEPUIS LE 2026-10-26 (demande de Julien) : « Offre » et « Crédit IA » (`?tab=credit`), qui était la page
 * `/parametres/credit` (elle redirige ici, `web/next.config.mjs`, retour de Stripe et e-mails compris). La Free n'a pas
 * l'onglet Crédit IA : la console ne lui ouvre pas cet écran, elle recharge depuis Claude (ses routes de solde sont fermées).
 * Une offre inconnue (API plus ancienne) garde les deux onglets : tout reste ouvert. Le Pro y lit son abonnement en clair
 * (`AbonnementPro`), le résilie ou annule la résiliation, et toutes les factures de l'espace s'y listent (`FacturesEspace`).
 *
 * Un troisième onglet, « Crédit WhatsApp » (`?tab=whatsapp`, plan du Crédit WhatsApp, tâche 11), n'apparaît que quand la
 * vue de l'offre le dit (`ongletCreditWhatsapp` : un numéro sur la ligne de crédit, jamais en Free ; une Entreprise y lit
 * « Illimité »). Une API qui ne rend pas encore ce champ ne l'ouvre pas.
 */
export default function OffrePage() {
  // `useSearchParams` impose une frontière Suspense au build (règle de Next 15).
  return <AppShell active="offre">{(session) => <Suspense fallback={null}><Offre session={session} /></Suspense>}</AppShell>;
}

type Onglet = 'offre' | 'credit' | 'whatsapp';

function Offre({ session }: { session: Session }) {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  // Avant `useOffre` : le retour d'un paiement du Pro oublie l'offre gardée, que la lecture qui suit refait donc.
  const [retour] = useState(retourDeStripe);
  // LE TUNNEL D'UN ESPACE NEUF (lot 3b) : venu du Pro (`?suite=demarrer`, `arriveeDUnNouvelEspace`), l'onglet garde la
  // suite ; au retour de Stripe, un onglet dans le tunnel repart vers la connexion de son numéro (`suiteApresPro`).
  useEffect(() => {
    let memoire: string | null = null;
    try {
      if (params.get('suite') === SUITE_DEMARRER) window.sessionStorage.setItem(CLE_SUITE, SUITE_DEMARRER);
      memoire = window.sessionStorage.getItem(CLE_SUITE);
    } catch { /* mémoire indisponible : la page reste celle de l'offre */ }
    const suite = suiteApresPro(window.location.search, memoire);
    if (suite) router.replace(suite);
  }, [params, router]);
  const vue = useOffre(session.tenantId);
  // La Free n'a pas l'écran du crédit ; une offre inconnue (`null`) garde tout ouvert.
  const avecCredit = vue === null || (vue !== undefined && vue.fonctions.has('console'));
  // Le Crédit WhatsApp, seulement quand la vue le dit (un numéro sur la ligne de crédit).
  const avecWhatsapp = avecCredit && vue !== undefined && vue !== null && vue.ongletCreditWhatsapp;
  const demande = params.get('tab');
  const onglet: Onglet = demande === 'credit' && avecCredit ? 'credit' : demande === 'whatsapp' && avecWhatsapp ? 'whatsapp' : 'offre';
  // Le crédit d'une agence vit dans sa facturation, même quand son espace est en Free.
  const chezLAgence = demande === 'credit' && vue?.agence?.role === 'agence' && !session.observation;
  const paiement = params.get('paiement');
  useEffect(() => { if (chezLAgence) router.replace(`/agence${paiement === null ? '' : `?paiement=${encodeURIComponent(paiement)}`}#credit`); }, [chezLAgence, paiement, router]);
  // L'onglet vit dans l'adresse : la page est partageable, et le retour de Stripe y ramène.
  const choisir = (cle: string): void => { router.replace(cle === 'credit' || cle === 'whatsapp' ? `/offre?tab=${cle}` : '/offre', { scroll: false }); };

  return (
    <div className="mx-auto max-w-liste space-y-6">
      <div className="space-y-4">
        <div className="space-y-1">
          <span className="text-xs font-medium text-ink-500">{t('Paramètres', 'Settings')}</span>
          <TitrePage>{t('Offre', 'Plan')}</TitrePage>
        </div>
        {avecCredit ? (
          <MbaTabs
            tabs={[
              { key: 'offre', label: t('Offre', 'Plan') },
              { key: 'credit', label: t('Crédit IA', 'AI credit') },
              ...(avecWhatsapp ? [{ key: 'whatsapp', label: t('Ligne de crédit', 'Credit line') }] : []),
            ]}
            active={onglet}
            onSelect={choisir}
          />
        ) : vue === undefined && (
          // La place de la barre, le temps de lire l'offre : sans elle, la page sautait quand les onglets apparaissaient.
          <div className="h-[2.375rem] border-b border-ink-200" aria-hidden="true" data-testid="offre-onglets-attente" />
        )}
      </div>
      {vue === undefined || chezLAgence
        ? <Squelette forme="carte" />
        : onglet === 'credit' ? <OngletCreditIA session={session} />
          : onglet === 'whatsapp' ? <OngletCreditWhatsapp session={session} />
            : <OffreInner session={session} vue={vue} retour={retour} />}
    </div>
  );
}

/** La fonction qui a mené ici, depuis un menu grisé (`/offre?fonction=inbox`). Lue après le montage de la coquille. */
function fonctionDemandee(): FonctionOffre | null {
  if (typeof window === 'undefined') return null;
  const f = new URLSearchParams(window.location.search).get('fonction');
  return (FONCTIONS_OFFRE as readonly string[]).includes(f ?? '') ? (f as FonctionOffre) : null;
}

/** Les limites montrées dans la grille, dans cet ordre. Les webhooks sortants y entrent avec leur écran (lot 12). */
const LIGNES_LIMITES = [
  'utilisateurs', 'contacts', 'envoisModelesMois', 'automations', 'widgets', 'tableaux', 'adressesWebhook',
  'journalWebhooksJours', 'stockageOctets', 'conservationJours', 'numeroInclus', 'badge',
] as const satisfies ReadonlyArray<keyof LimitesOffre>;

/**
 * Le retour de la page de Stripe (`/offre?pro=recu` ou `?pro=abandon`). Un paiement reçu oublie l'offre gardée par la
 * console : le webhook la fait passer en Pro, et la page doit la relire au lieu de servir la Base d'il y a une minute.
 */
function retourDeStripe(): 'recu' | 'abandon' | null {
  if (typeof window === 'undefined') return null;
  const r = new URLSearchParams(window.location.search).get('pro');
  if (r === 'recu') oublierOffre();
  return r === 'recu' || r === 'abandon' ? r : null;
}

/** Le retour de la page de Stripe pour le Solo (`/offre?solo=recu`), qui oublie aussi l'offre gardée par la console. */
function retourDuSolo(): 'recu' | null {
  if (typeof window === 'undefined') return null;
  const r = new URLSearchParams(window.location.search).get('solo');
  if (r === 'recu') oublierOffre();
  return r === 'recu' ? r : null;
}


function OffreInner({ session, vue, retour }: { session: Session; vue: VueOffre | null; retour: 'recu' | 'abandon' | null }) {
  const t = useT();
  const [demandee] = useState(fonctionDemandee);
  const [retourSolo] = useState(retourDuSolo);
  const [paiement, setPaiement] = useState<'mois' | 'an' | 'portail' | 'essai' | null>(null);
  const [erreurPaiement, setErreurPaiement] = useState<string | null>(null);
  const [proIndisponible, setProIndisponible] = useState(false);
  /** Le choix « rendre le numéro » fait sur cette page (lot 6, B2b) : `null` = celui de la vue. */
  const [rendreChoisi, setRendreChoisi] = useState<boolean | null>(null);
  const [rendreEnCours, setRendreEnCours] = useState(false);
  const [erreurRendre, setErreurRendre] = useState<string | null>(null);
  /** Les sièges après un retrait fait sur cette page (spec offres v2, livraison 7) : `null` = ceux de la vue. */
  const [achetesChoisis, setAchetesChoisis] = useState<number | null>(null);
  const confirmer = useConfirmation();
  const [retraitEnCours, setRetraitEnCours] = useState(false);
  const [erreurSieges, setErreurSieges] = useState<string | null>(null);

  /**
   * Retirer un utilisateur payé : confirmé d'abord (aucun remboursement, et le reprendre refacture un prorata) ; refusé tant
   * que les membres actifs ne tiennent pas dans le reste.
   */
  async function retirerUnSiege(achetes: number): Promise<void> {
    const ok = await confirmer({
      titre: t('Retirer un utilisateur payé', 'Remove a paid user'),
      message: t('La période en cours n’est pas remboursée, et reprendre cet utilisateur plus tard facturera de nouveau un prorata.',
        'The current period is not refunded, and taking this user back later charges a prorated amount again.'),
      confirmer: t('Retirer', 'Remove'),
    });
    if (!ok) return;
    setRetraitEnCours(true);
    setErreurSieges(null);
    try {
      setAchetesChoisis((await changerSieges(session.tenantId, achetes, achetes - 1)).sieges);
      // La carte d'abonnement dit aussi les sièges : la vue entière est relue, pas seulement oubliée.
      await relireOffre(session.tenantId);
    } catch (err) {
      setErreurSieges(erreurDeChargement(err, t));
    } finally {
      setRetraitEnCours(false);
    }
  }

  /** Rendre le numéro fourni à la fin du Pro, ou le garder. */
  async function choisirRendre(rendre: boolean): Promise<void> {
    setRendreEnCours(true);
    setErreurRendre(null);
    try {
      setRendreChoisi((await rendreNumero(session.tenantId, rendre)).rendreNumero);
      // La confirmation de résiliation dit ce que devient le numéro : elle lit la vue, qui est relue.
      await relireOffre(session.tenantId);
    } catch (err) {
      setErreurRendre(erreurDeChargement(err, t));
    } finally {
      setRendreEnCours(false);
    }
  }

  /** L'essai gratuit sans carte de la formule Pro (2026-12-17) : un appel, puis l'offre relue ; rien chez Stripe. */
  async function essayerPro(): Promise<void> {
    setPaiement('essai');
    setErreurPaiement(null);
    try {
      await demarrerEssai(session.tenantId, 'pro');
      await relireOffre(session.tenantId);
    } catch (err) {
      setErreurPaiement(erreurDeChargement(err, t));
    } finally {
      setPaiement(null);
    }
  }

  /** Le paiement ou le portail : la console redirige vers l'adresse de Stripe que l'API rend. */
  async function ouvrirStripe(geste: 'mois' | 'an' | 'portail'): Promise<void> {
    setPaiement(geste);
    setErreurPaiement(null);
    try {
      const r = geste === 'portail' ? await portailPro(session.tenantId) : await payerPro(session.tenantId, geste);
      window.location.assign(r.url);
    } catch (err) {
      setPaiement(null);
      // Une API qui n'a pas encore la route (404), ou un Pro pas encore en vente (503) : le Support, comme avant. Le portail
      // n'a pas de repli, son refus se dit.
      if (geste !== 'portail' && err instanceof ApiError && (err.status === 404 || err.status === 503)) {
        setProIndisponible(true);
        return;
      }
      setErreurPaiement(erreurDeChargement(err, t));
    }
  }

  const libelleLimite = (k: (typeof LIGNES_LIMITES)[number]): string => ({
    utilisateurs: t('Utilisateurs', 'Users'),
    // Toutes les offres comptent aussi ceux qui écrivent (2026-10-25, 2026-11-13 puis 2026-11-25) ; l'Entreprise est
    // sans limite dans la grille.
    contacts: t('Contacts (ceux qui vous écrivent compris)', 'Contacts (including those who write to you)'),
    envoisModelesMois: t('Modèles envoyés par mois', 'Templates sent per month'),
    automations: t('Automations allumées', 'Active automations'),
    widgets: t('Widgets WhatsApp', 'WhatsApp widgets'),
    tableaux: t('Tableaux de bord enregistrés', 'Saved dashboards'),
    adressesWebhook: t('Adresses de webhook sortant actives', 'Active outgoing webhook addresses'),
    journalWebhooksJours: t('Journal des webhooks sortants', 'Outgoing webhook log'),
    stockageOctets: t('Fichiers de la médiathèque', 'Media library files'),
    conservationJours: t('Conservation des conversations', 'Conversation retention'),
    numeroInclus: t('Numéro WhatsApp inclus', 'WhatsApp number included'),
    badge: t('Mention « Messaging Me » sur le widget', '“Messaging Me” mention on the widget'),
  })[k];

  const valeurLimite = (l: LimitesOffre, k: (typeof LIGNES_LIMITES)[number]): string => {
    const v = l[k];
    if (typeof v === 'boolean') return v ? t('Oui', 'Yes') : t('Non', 'No');
    if (v === undefined) return '';
    if (v === null) return t('Sans limite', 'Unlimited');
    // Une offre sans la fonction : « Aucun », jamais « 0 ».
    if (k === 'tableaux' && v === 0) return t('Aucun', 'None');
    if (k === 'stockageOctets') return v === 0 ? t('Aucun', 'None') : `${Math.round(v / (1024 * 1024))} Mo`;
    if (k === 'conservationJours') return v === 0 ? t('Sans limite', 'Unlimited') : t(`${v} jours`, `${v} days`);
    if (k === 'journalWebhooksJours') return t(`${v} jours`, `${v} days`);
    return v.toLocaleString('fr-FR');
  };

  if (vue === null) {
    return (
      <p className="text-sm text-ink-500" data-testid="offre-inconnue">
        {t('L’offre de cet espace n’est pas encore disponible. Réessayez dans quelques minutes.', 'This workspace’s plan is not available yet. Try again in a few minutes.')}
      </p>
    );
  }

  // L'offre suivante (spec Business) : la Free vers le Pro, le Pro vers le Business, le Business vers l'Entreprise. Une API
  // d'avant le Business ne le met pas dans la grille : le Pro mène alors à l'Entreprise, comme avant.
  // Un marchand n'achète rien ici : son agence tient sa formule (0367). Ni offre suivante, ni factures, ni autres colonnes.
  const agence = agenceDuMarchand(vue);
  const suivante: NomOffre | null = agence !== null ? null : vue.offre === 'free' ? 'pro'
    : vue.offre === 'pro' ? (vue.grille.business ? 'business' : 'entreprise')
      : vue.offre === 'business' ? 'entreprise' : null;
  const offreDemandee = demandee ? offreQuiOuvre(vue, demandee) : null;
  /** Les colonnes de la grille : les offres que l'API connaît (le Business manque à une API d'avant lui). */
  const colonnes = NOMS_OFFRES.filter((o) => vue.grille[o] !== undefined && (agence === null || o === vue.offre));
  /**
   * Les contacts au-delà de la limite (2026-10-26), comptés par le serveur : la marche à suivre sous la jauge. En Free, par
   * Claude, la seule voie sans console, et sans plafond du jour tant que l'espace dépasse ; ailleurs, la liste des contacts
   * aussi. Rien sous la limite, ni sur une API plus ancienne.
   */
  const enTrop = vue.contactsEnTrop;
  const [fr, en, s] = [fmtNum(enTrop, 'fr'), fmtNum(enTrop, 'en'), enTrop > 1 ? 's' : ''];
  const alerteContacts = enTrop === 0 ? undefined
    : t(`Votre espace compte ${fr} contact${s} de trop : tant qu’il est plein, aucun contact ne peut être créé ni importé, et un nouveau client qui vous écrit n’entre pas. Demandez à votre IA d’en supprimer au moins ${fr}, et quelques-uns de plus pour laisser entrer de nouveaux clients (par exemple les plus anciens, ou ceux d’une étiquette) : tant que l’espace dépasse sa limite, ces suppressions ne sont pas limitées par jour.`,
      `Your workspace is ${en} over its contact limit: as long as it is full, no contact can be created or imported, and a new customer who writes to you does not get in. Ask your AI to delete at least ${en} of them, and a few more to let new customers in (for example the oldest, or those with a tag): as long as the workspace is above its limit, these deletions are not capped per day.`);
  const jauges: Array<{ cle: string; libelle: string; utilise: number | null; max: number | null; note?: string; alerte?: string }> = [
    // Tous les contacts comptent, ceux qui écrivent compris, dans toutes les offres (2026-11-25).
    { cle: 'contacts', libelle: t('Contacts', 'Contacts'), utilise: vue.usage.contacts, max: vue.limites.contacts,
      note: t('Tous comptent, ceux qui vous écrivent compris : au-delà, un nouveau client qui vous écrit n’entre pas dans Messaging Me.',
        'All of them count, including those who write to you: beyond that, a new customer who writes to you does not get into Messaging Me.'),
      alerte: alerteContacts },
    { cle: 'modeles', libelle: t('Modèles envoyés ce mois-ci', 'Templates sent this month'), utilise: vue.usage.envoisModelesMois, max: vue.limites.envoisModelesMois,
      note: t('Les réponses dans les 24 h qui suivent un message du client ne sont jamais comptées.', 'Replies within 24 hours of a customer message are never counted.') },
    { cle: 'automations', libelle: t('Automations allumées', 'Active automations'), utilise: vue.usage.automations, max: vue.limites.automations },
    { cle: 'membres', libelle: t('Utilisateurs', 'Users'), utilise: vue.usage.membres, max: vue.limites.utilisateurs },
  ];

  // L'abonnement Pro en clair : en tête quand il court, après « Passer en Pro » quand il est fini (une Free revenue).
  const abonnement = vue.abonnement;
  const carteAbonnement = abonnement ? <AbonnementPro tenantId={session.tenantId} vue={{ ...vue, abonnement }} /> : null;
  const proVivant = abonnement !== null && abonnement.statut !== 'termine';
  /** Le Pro est en essai : le numéro fourni s'y paie à part (lot 2 du 2026-11-17), sa carte reste donc visible. */
  const enEssai = proVivant && Boolean(vue.essai?.finLe) && new Date(vue.essai?.finLe ?? 0).getTime() > Date.now();
  /** L'essai sans carte (2026-12-17) : offert à cet espace par une API qui sait l'ouvrir, ou en cours. */
  const essaiPropose = essaiOffert(vue);
  const essaiCourt = essaiEnCours(vue) !== null;

  return (
    <div className="space-y-6">
      <div>
        <IntroPage>
          {t('Votre espace est en offre', 'Your workspace is on the')}{' '}
          <strong className="font-semibold text-ink-900" data-testid="offre-actuelle">{nomDeLOffre(vue.offre, t)}</strong>
          {t('.', ' plan.')}
          {agence !== null && <span data-testid="offre-agence">{' '}{t(`Pour en changer, voyez avec ${agence}.`, `To change it, ask ${agence}.`)}</span>}
        </IntroPage>
        {retour === 'recu' && (
          <p className="mt-3 rounded-carte border border-succes-200 bg-succes-50 px-4 py-3 text-sm text-succes-700" data-testid="offre-paiement-recu">
            {t('Paiement reçu : votre espace passe en formule Pro dans quelques instants. Rechargez la page si la grille ne l’indique pas encore.',
              'Payment received: your workspace moves to Pro in a few moments. Reload the page if the grid does not show it yet.')}
          </p>
        )}
        {retourSolo === 'recu' && (
          <p className="mt-3 rounded-carte border border-succes-200 bg-succes-50 px-4 py-3 text-sm text-succes-700" data-testid="offre-solo-recu">
            {t('Paiement reçu : votre espace passe en formule Solo dans quelques instants. Rechargez la page si la grille ne l’indique pas encore.',
              'Payment received: your workspace moves to Solo in a few moments. Reload the page if the grid does not show it yet.')}
          </p>
        )}
        {retour === 'abandon' && (
          <p className="mt-3 text-sm text-ink-500" data-testid="offre-paiement-abandon">
            {t('Paiement abandonné : rien n’a été débité.', 'Payment cancelled: nothing was charged.')}
          </p>
        )}
      </div>

      {/* L'essai sans carte qui court : sa fin, et où payer pour garder la formule (le bandeau y mène, `#payer`). Pas au
          retour d'un paiement : le temps du webhook, la page ne propose pas de payer une seconde fois (comme la Free). */}
      {retour !== 'recu' && retourSolo !== 'recu' && <EssaiOffre tenantId={session.tenantId} vue={vue} />}

      {proVivant && carteAbonnement}

      {demandee && offreDemandee && offreDemandee !== vue.offre && (
        <p className="rounded-carte border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-700" data-testid="offre-raison">
          {t(`« ${libelleFonction(demandee, t)} » fait partie de l’offre ${nomDeLOffre(offreDemandee, t)}.`,
            `“${libelleFonction(demandee, t)}” is part of the ${nomDeLOffre(offreDemandee, t)} plan.`)}
        </p>
      )}

      {demandee && agence !== null && !vue.fonctions.has(demandee) && (
        <p className="rounded-carte border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-700" data-testid="offre-raison">
          {t(`« ${libelleFonction(demandee, t)} » ne fait pas partie de votre formule. Voyez avec ${agence}.`,
            `“${libelleFonction(demandee, t)}” is not in your plan. Ask ${agence}.`)}
        </p>
      )}

      <section className="rounded-carte border border-ink-200 bg-white p-5" data-testid="offre-usage">
        <h2 className="text-sm font-semibold text-ink-900">{t('Ce que votre espace consomme', 'What your workspace uses')}</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {jauges.map((j) => {
            const plein = j.max !== null && j.utilise !== null && j.utilise >= j.max;
            return (
              <div key={j.cle} data-testid={`offre-usage-${j.cle}`}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="text-ink-500">{j.libelle}</span>
                  <span className={`tabular-nums font-medium ${plein ? 'text-danger' : 'text-ink-900'}`}>
                    {j.max === null
                      ? t('Sans limite', 'Unlimited')
                      : `${(j.utilise ?? 0).toLocaleString('fr-FR')} / ${j.max.toLocaleString('fr-FR')}`}
                  </span>
                </div>
                {j.max !== null && (
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-100">
                    <div className={`h-full rounded-full ${plein ? 'bg-danger' : 'bg-brand-500'}`} style={{ width: `${Math.min(100, Math.round(((j.utilise ?? 0) / Math.max(1, j.max)) * 100))}%` }} />
                  </div>
                )}
                {j.note && j.max !== null && <p className="mt-1 text-xs text-ink-400">{j.note}</p>}
                {j.alerte && <p className="mt-1.5 text-xs text-danger" data-testid={`offre-usage-${j.cle}-en-trop`}>{j.alerte}</p>}
              </div>
            );
          })}
        </div>
      </section>

      {suivante && (
        // `#payer` : le bandeau de l'essai terminé y mène (2026-12-18) ; pendant un essai, l'ancre est celle de `EssaiOffre`.
        <section id={suivante === 'pro' ? 'payer' : undefined} className="flex scroll-mt-24 flex-wrap items-center gap-3 rounded-carte border border-ink-200 bg-white p-5" data-testid={TESTID_CSM.passerAuPro}>
          <p className="min-w-0 flex-1 text-sm text-ink-500">
            {/* Les arguments du Pro resserré (spec offres v2, livraison 5) : ses contacts se lisent dans la grille du serveur, qui
                peut encore les dire sans limite (une API plus ancienne que la console). */}
            {suivante === 'pro'
              ? (vue.grille.pro.limites.contacts != null
                ? t(`La formule Pro ouvre la console (l’Inbox, les scénarios, les statistiques), gère jusqu’à ${valeurLimite(vue.grille.pro.limites, 'contacts')} contacts et lève les limites d’envois et d’automations.`,
                  `Pro unlocks the console (the Inbox, scenarios, statistics), manages up to ${valeurLimite(vue.grille.pro.limites, 'contacts')} contacts and lifts the sending and automation limits.`)
                : t('La formule Pro ouvre la console (l’Inbox, les scénarios, les statistiques) et lève les limites de contacts, d’envois et d’automations.',
                  'Pro unlocks the console (the Inbox, scenarios, statistics) and lifts the contact, sending and automation limits.'))
              : suivante === 'business'
                // Le Business (spec Business) : posé par Messaging Me à la demande, jamais payé en ligne ; la carte mène au Support.
                ? t(`Le Business ajoute le Meta Business Agent, les assistants de configuration, l’assistant d’aide, le widget personnalisable, les rôles de l’équipe, HubSpot, l’analyse de chaque conversation, des tableaux de bord personnalisés, les réponses par e-mail dans l’Inbox, l’accompagnement de la mise en route et le support prioritaire${vue.prixBusiness ? `, pour ${prixEn(vue.prixBusiness.moisCentimes, vue.devise.code)} HT par mois` : ''}. Essai de 14 jours sur demande.`,
                  `Business adds the Meta Business Agent, the setup assistants, the help assistant, the customisable widget, team roles, HubSpot, the analysis of each conversation, custom dashboards, email replies in the Inbox, onboarding and priority support${vue.prixBusiness ? `, for ${prixEn(vue.prixBusiness.moisCentimes, vue.devise.code)} excl. VAT a month` : ''}. 14-day trial on request.`)
                : t('L’Entreprise ajoute les publicités et les chaînes WhatsApp, le RCS, Salesforce, Dynamics et Batch, le Performance Lab complet et une équipe à votre mesure, sur devis.',
                  'Enterprise adds WhatsApp ads and channels, RCS, Salesforce, Dynamics and Batch, the full Performance Lab and a team sized for you, on quote.')}
          </p>
          {suivante === 'pro' && retour === 'recu' ? null : suivante === 'pro' && vue.prixPro && !proIndisponible && essaiPropose ? (
            // L'essai sans carte remplace le paiement (2026-12-17) : le serveur ouvrirait l'essai de toute façon.
            <>
            <div className="flex flex-wrap items-center gap-2">
              <Bouton onClick={() => void essayerPro()} enCours={paiement === 'essai'} disabled={paiement !== null} data-testid="offre-essayer-pro">
                {t(`Essayer Pro ${vue.essai?.jours ?? 14} jours`, `Try Pro for ${vue.essai?.jours ?? 14} days`)}
              </Bouton>
            </div>
            <p className="w-full text-sm text-ink-700" data-testid="offre-essai">
              {t(`Essai gratuit de ${vue.essai?.jours ?? 14} jours, sans carte : rien à payer, aucune page de paiement. À la fin de l’essai, sans paiement, votre espace repasse en formule Free.`,
                `${vue.essai?.jours ?? 14}-day free trial, no card needed: nothing to pay, no payment page. When the trial ends, without payment, your workspace goes back to the Free plan.`)}
            </p>
            </>
          ) : suivante === 'pro' && vue.prixPro && !proIndisponible ? (
            // Le Pro se paie sur la page de Stripe (lot 6, B1) ; le webhook signé, et lui seul, ouvre les fonctions.
            <>
            <div className="flex flex-wrap items-center gap-2">
              <Bouton onClick={() => void ouvrirStripe('mois')} enCours={paiement === 'mois'} disabled={paiement !== null} data-testid="offre-payer-mois">
                {t(`Mensuel, ${prixEn(vue.prixPro.moisCentimes, vue.devise.code)} HT`, `Monthly, ${prixEn(vue.prixPro.moisCentimes, vue.devise.code)} excl. VAT`)}
              </Bouton>
              <Bouton variante="secondaire" onClick={() => void ouvrirStripe('an')} enCours={paiement === 'an'} disabled={paiement !== null} data-testid="offre-payer-an">
                {t(`Annuel, ${prixEn(vue.prixPro.anCentimes, vue.devise.code)} HT`, `Yearly, ${prixEn(vue.prixPro.anCentimes, vue.devise.code)} excl. VAT`)}
              </Bouton>
            </div>
            {/* L'essai de 14 jours (spec offres v2), une fois par espace : la carte est demandée, rien n'est prélevé avant sa fin. */}
            {vue.essai?.possible && (
              <p className="w-full text-sm text-ink-700" data-testid="offre-essai">
                {t(`Essai gratuit de ${vue.essai.jours} jours : la carte est demandée sur la page de Stripe, et rien n’est prélevé avant la fin de l’essai.`,
                  `${vue.essai.jours}-day free trial: the card is entered on the Stripe page, and nothing is charged before the trial ends.`)}
              </p>
            )}
            {/* Depuis la livraison B2b, le numéro fourni est inclus : son abonnement à part s'arrête, avec un avoir, au premier
                paiement du Pro (après l'essai, s'il y en a un). */}
            {/* Les sièges (livraison 7) : 3 utilisateurs inclus, puis un prix par utilisateur, dans la formule du Pro. */}
            {vue.prixSiege && vue.grille.pro.limites.utilisateurs !== null && (
              <p className="w-full text-xs text-ink-500" data-testid="offre-sieges-prix">
                {t(`La formule Pro comprend ${vue.grille.pro.limites.utilisateurs} utilisateurs ; chaque utilisateur en plus coûte ${prixEn(vue.prixSiege.moisCentimes, vue.devise.code)} HT par mois (${prixEn(vue.prixSiege.anCentimes, vue.devise.code)} HT par an avec la formule Pro annuelle).`,
                  `Pro includes ${vue.grille.pro.limites.utilisateurs} users; each extra user costs ${prixEn(vue.prixSiege.moisCentimes, vue.devise.code)} excl. VAT a month (${prixEn(vue.prixSiege.anCentimes, vue.devise.code)} excl. VAT a year with yearly Pro).`)}
              </p>
            )}
            <p className="w-full text-xs text-ink-500" data-testid="offre-numero-inclus">
              {t('Le numéro WhatsApp que nous vous fournissons est inclus en formule Pro : s’il est déjà payé à part, cet abonnement s’arrête au premier paiement de la formule Pro, avec un avoir.',
                'The WhatsApp number we provide is included in Pro: if it is already paid separately, that subscription stops at the first Pro payment, with a credit.')}
            </p>
            </>
          ) : (
            // Pas encore en vente (API plus ancienne, prix pas posés), le Business ou l'Entreprise : le Support, sujet prérempli.
            <Link href={`/support?sujet=${suivante}`} className={classesBouton('principal')} data-testid={`offre-passer-${suivante}`}>
              {suivante === 'pro' ? t('Passer en Pro', 'Upgrade to Pro') : t('Nous contacter', 'Contact us')}
            </Link>
          )}
          {erreurPaiement && vue.offre !== 'pro' && <p className="w-full text-sm text-danger" data-testid="offre-paiement-erreur">{erreurPaiement}</p>}
        </section>
      )}

      {/* Le Solo (spec du 2026-12-16) : rien tant qu'il n'est pas en vente ; la Free l'achète, le Solo monte, le Pro descend. */}
      {agence === null && <SoloOffre tenantId={session.tenantId} vue={vue} />}

      {/* L'Entreprise est sur devis : aucun prix de cette page ne la concerne. */}
      {session.role === 'admin' && vue.offre !== 'entreprise' && <ChoixDevise tenantId={session.tenantId} vue={vue} />}

      {!proVivant && carteAbonnement}

      {vue.offre === 'pro' && vue.suiteDuNumero && (() => {
        // La suite du numéro fourni (lot 6, B2b) : inclus tant que le Pro court ; à sa fin prévue, payé à part sur
        // la même carte, ou rendu si l'administrateur l'a choisi (réversible tant que le Pro court).
        const fin = vue.suiteDuNumero.finPrevueLe;
        const rendre = rendreChoisi ?? vue.suiteDuNumero.rendreNumero;
        const date = fin === null ? '' : new Date(fin).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
        return (
          <section className="flex flex-wrap items-center gap-3 rounded-carte border border-ink-200 bg-white p-5" data-testid={TESTID_CSM.numeroALaFinDuPro}>
            <p className="min-w-0 flex-1 text-sm text-ink-500">
              {fin === null
                // Le choix de le rendre se pose aussi sans fin prévue (`return_number_at_plan_end`) : il se dit, et se défait.
                ? rendre
                  ? t('Votre numéro WhatsApp fourni est inclus dans votre formule Pro. Quand elle se terminera, il sera rendu : ses envois seront coupés, puis il sera libéré 7 jours après.',
                    'Your provided WhatsApp number is included in your Pro plan. When the plan ends, it will be given back: its sending stops, and it is released 7 days later.')
                  : t('Votre numéro WhatsApp fourni est inclus dans votre formule Pro.', 'Your provided WhatsApp number is included in your Pro plan.')
                : rendre
                  ? t(`Votre formule Pro se termine le ${date}, et votre numéro WhatsApp fourni sera alors rendu : ses envois seront coupés, puis il sera libéré 7 jours après.`,
                    `Your Pro plan ends on ${date}, and your provided WhatsApp number will then be given back: its sending stops, and it is released 7 days later.`)
                  : t(`Votre formule Pro se termine le ${date}. Votre numéro WhatsApp fourni passera alors à ${prixEn(TARIFS_HT[vue.devise.code].numero.mois, vue.devise.code)} HT par mois, sur la même carte.`,
                    `Your Pro plan ends on ${date}. Your provided WhatsApp number will then cost ${prixEn(TARIFS_HT[vue.devise.code].numero.mois, vue.devise.code)} excl. VAT a month, on the same card.`)}
            </p>
            {(fin !== null || rendre) && (rendre ? (
              <Bouton variante="secondaire" onClick={() => void choisirRendre(false)} enCours={rendreEnCours} disabled={rendreEnCours} data-testid="offre-garder-numero">
                {t('Garder mon numéro', 'Keep my number')}
              </Bouton>
            ) : (
              <Bouton variante="secondaire" onClick={() => void choisirRendre(true)} enCours={rendreEnCours} disabled={rendreEnCours} data-testid="offre-rendre-numero">
                {t('Rendre mon numéro à la fin de la formule Pro', 'Give back my number when Pro ends')}
              </Bouton>
            ))}
            {erreurRendre && <p className="w-full text-sm text-danger" data-testid="offre-rendre-erreur">{erreurRendre}</p>}
          </section>
        );
      })()}

      {vue.offre === 'pro' && vue.sieges && (() => {
        // Les utilisateurs du Pro (livraison 7) : les 3 inclus, ceux achetés en plus, le prix du suivant. Un utilisateur
        // s'ajoute en invitant un membre (le prix est dit à ce moment) ; un utilisateur payé se retire ici, sans remboursement.
        const achetes = achetesChoisis ?? vue.sieges.achetes;
        const prix = vue.prixSiege ? (vue.sieges.periodicite === 'an' ? vue.prixSiege.anCentimes : vue.prixSiege.moisCentimes) : null;
        return (
          <section className="flex flex-wrap items-center gap-3 rounded-carte border border-ink-200 bg-white p-5" data-testid="offre-sieges">
            <p className="min-w-0 flex-1 text-sm text-ink-500">
              {achetes === 0
                ? t(`Votre formule Pro comprend ${vue.sieges.inclus} utilisateurs.`, `Your Pro plan includes ${vue.sieges.inclus} users.`)
                : t(`Votre formule Pro comprend ${vue.sieges.inclus} utilisateurs, et ${achetes} utilisateur${achetes > 1 ? 's' : ''} payé${achetes > 1 ? 's' : ''} en plus.`,
                  `Your Pro plan includes ${vue.sieges.inclus} users, and ${achetes} paid extra user${achetes > 1 ? 's' : ''}.`)}
              {prix !== null && (vue.sieges.periodicite === 'an'
                ? t(` Un utilisateur de plus : ${prixEn(prix, vue.devise.code)} HT par an, proposé quand vous invitez un membre au-delà.`, ` One more user: ${prixEn(prix, vue.devise.code)} excl. VAT a year, offered when you invite a member beyond that.`)
                : t(` Un utilisateur de plus : ${prixEn(prix, vue.devise.code)} HT par mois, proposé quand vous invitez un membre au-delà.`, ` One more user: ${prixEn(prix, vue.devise.code)} excl. VAT a month, offered when you invite a member beyond that.`))}
            </p>
            {achetes > 0 && (
              <Bouton variante="secondaire" onClick={() => void retirerUnSiege(achetes)} enCours={retraitEnCours} disabled={retraitEnCours} data-testid="offre-retirer-siege">
                {t('Retirer un utilisateur payé', 'Remove a paid user')}
              </Bouton>
            )}
            {achetes > 0 && (
              <p className="w-full text-xs text-ink-400">
                {t('Un retrait ne rembourse pas la période en cours. Désactivez d’abord le membre en trop dans « Compte & équipe ».',
                  'A removal does not refund the current period. First deactivate the extra member in “Account & team”.')}
              </p>
            )}
            {erreurSieges && <p className="w-full text-sm text-danger" data-testid="offre-sieges-erreur">{erreurSieges}</p>}
          </section>
        );
      })()}

      {/* Les packs de 1 000 contacts du Pro (2026-11-24) et du Business (2026-11-26) : rien ailleurs, ni sur une API plus ancienne. */}
      {/* Pas pendant un essai sans carte : un pack s'ajoute à un abonnement Pro, que l'essai n'a pas (le serveur le refuse). */}
      {!essaiCourt && <PacksContactsPro tenantId={session.tenantId} vue={vue} />}

      {/* L'ancien bloc, pour une API qui ne rend pas encore l'abonnement (la console part avant l'API). */}
      {vue.offre === 'pro' && vue.agence === null && abonnement === null && !essaiCourt && (
        <section className="flex flex-wrap items-center gap-3 rounded-carte border border-ink-200 bg-white p-5" data-testid="offre-abonnement">
          {vue.essai?.finLe && (
            <p className="w-full text-sm text-ink-700" data-testid="offre-essai-fin">
              {t(`Votre essai de la formule Pro se termine le ${new Date(vue.essai.finLe).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })} : sans résiliation, le premier paiement a lieu ce jour-là.`,
                `Your Pro trial ends on ${new Date(vue.essai.finLe).toLocaleDateString(balise('en'), { day: 'numeric', month: 'long', year: 'numeric' })}: unless you cancel, the first payment happens that day.`)}
            </p>
          )}
          <p className="min-w-0 flex-1 text-sm text-ink-500">
            {t('Changer de carte, retrouver vos factures ou résilier : tout se fait sur la page de Stripe.',
              'Change your card, find your invoices or cancel: it all happens on the Stripe page.')}
          </p>
          <Bouton variante="secondaire" onClick={() => void ouvrirStripe('portail')} enCours={paiement === 'portail'} disabled={paiement !== null} data-testid="offre-portail">
            {t('Gérer mon abonnement', 'Manage my subscription')}
          </Bouton>
          {erreurPaiement && <p className="w-full text-sm text-danger" data-testid="offre-paiement-erreur">{erreurPaiement}</p>}
        </section>
      )}

      {/* Le numéro fourni payé à part (une Free, un Pro EN ESSAI, qui le paie depuis le 2026-11-17, ou un Solo, qui ne
          l'inclut pas) : sa résiliation se cherche ici, avec les factures. */}
      {agence === null && (!proVivant || enEssai || abonnement?.formule === 'solo') && <AbonnementNumeroOffre tenantId={session.tenantId} />}

      {agence === null && <FacturesEspace tenantId={session.tenantId} />}

      <section className="overflow-x-auto rounded-carte border border-ink-200 bg-white" data-testid="offre-grille">
        <table className="w-full min-w-[34rem] text-sm">
          <thead>
            <tr className="border-b border-ink-100 text-left">
              <th className="px-4 py-3 font-medium text-ink-500" />
              {colonnes.map((o) => (
                <th key={o} className={`px-4 py-3 text-center font-semibold ${o === vue.offre ? 'bg-brand-50 text-brand-700' : 'text-ink-900'}`} data-testid={`offre-colonne-${o}`}>
                  {nomDeLOffre(o, t)}
                  {o === vue.offre && <span className="ml-1.5 text-xs font-medium">{t('(la vôtre)', '(yours)')}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {FONCTIONS_OFFRE.map((f) => (
              <tr key={f} className="border-b border-ink-100 last:border-0">
                <td className="px-4 py-2 text-ink-900">{libelleFonction(f, t)}</td>
                {colonnes.map((o) => (
                  <td key={o} className={`px-4 py-2 text-center ${o === vue.offre ? 'bg-brand-50' : ''}`}>
                    {vue.grille[o]!.fonctions.has(f)
                      ? <Icone nom="valide" taille="ligne" className="inline text-succes" titre={t('Inclus', 'Included')} />
                      : <Icone nom="cadenas" taille="ligne" className="inline text-ink-300" titre={t('Non inclus', 'Not included')} />}
                  </td>
                ))}
              </tr>
            ))}
            {LIGNES_LIMITES.filter((k) => vue.grille.free.limites[k] !== undefined).map((k) => (
              <tr key={k} className="border-b border-ink-100 last:border-0">
                <td className="px-4 py-2 text-ink-900">{libelleLimite(k)}</td>
                {colonnes.map((o) => (
                  <td key={o} className={`px-4 py-2 text-center tabular-nums text-ink-700 ${o === vue.offre ? 'bg-brand-50' : ''}`}>
                    {valeurLimite(vue.grille[o]!.limites, k)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
