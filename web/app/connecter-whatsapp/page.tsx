'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { TitrePage, IntroPage } from '@/components/TitrePage';
import { ParcoursNumero, BoutonPortail } from '@/components/ParcoursNumero';
import { QuiRegleMeta } from '@/components/QuiRegleMeta';
import { ChoixOffre } from '@/components/ChoixOffre';
import { ChoixLangue } from '@/components/ChoixLangue';
import { AccueilTunnel } from '@/components/AccueilTunnel';
import { MbaNotice } from '@/components/MbaNotice';
import { MesureEntree } from '@/components/MesureEntree';
import { RepriseHistorique } from '@/components/RepriseHistorique';
import { noterEtape } from '@/lib/mesure';
import { Bouton, classesBouton } from '@/components/Bouton';
import type { Session } from '@/lib/session';
import { useT } from '@/lib/i18n';
import { ecrirePreferencesEmails, getAccountStatus, type AccountStatusResponse } from '@/lib/api';
import { apiDeLaSession } from '@/lib/api/connexion-numero';
import { CLE_FORMULE, CLE_SUITE, enSuiteDeDemarrage, SUITE_DEMARRER } from '@/lib/demarrer';
import { relireOffre, useOffre } from '@/lib/use-offre';
import { essaiEnCours, jourDeFin, joursDEssai, nomDeLOffre } from '@/lib/offre';
import { TARIFS_HT } from '@/lib/partage/devises';
import { prixEn } from '@/lib/prix';
import { oublierTunnel } from '@/lib/tunnel-garde';
import { estTelephone } from '@/lib/conseil-ordinateur';
import type { IssueRetour } from '@/lib/partage/parcours-connexion';

/**
 * « CONNECTER WHATSAPP » dans la console (lot 3b, spec `docs/superpowers/specs/2026-10-05-numero-fourni-design.md`).
 * Le parcours lui-même vit dans `ParcoursNumero`, partagé avec `/brancher`, la page qu'ouvre le lien de Claude Code
 * (lot 3c) ; celle-ci y ajoute la coquille, la session et l'état du compte.
 *
 * « Qui paie vos messages à Meta ? » (`QuiRegleMeta`, révision du Crédit WhatsApp, lot B) ouvre le guide : la voie de la
 * carte chez Meta y mène, une fois choisie (aucune voie n'est choisie d'avance, Julien, 2026-11-17). Un numéro connecté garde les deux cartes, qui disent l'état de son Crédit
 * WhatsApp ; une fois l'option arrêtée, la carte chez Meta y rouvre le guide.
 */
/** Ce que la page dit au retour de Meta (`?connexion=`, `ISSUES_RETOUR` de `src/http/embedded-signup-retour.ts`). */
const RETOUR_META = {
  ok: { genre: 'success', fr: 'Votre numéro WhatsApp est relié.', en: 'Your WhatsApp number is connected.' },
  a_activer: { genre: 'success', fr: 'Votre numéro est relié. Il reste à l’activer : suivez l’étape ci-dessous.', en: 'Your number is connected. It still needs activating: follow the step below.' },
  sans_numero: { genre: 'warning', fr: 'Votre compte WhatsApp est relié, sans numéro pour l’instant. Relancez la connexion et saisissez votre numéro chez Meta.', en: 'Your WhatsApp account is connected, without a number for now. Start the connection again and enter your number at Meta.' },
  annulee: { genre: 'warning', fr: 'La connexion chez Meta n’est pas allée au bout. Vous pouvez la reprendre.', en: 'The connection at Meta did not finish. You can start it again.' },
  echec: { genre: 'error', fr: 'La connexion n’a pas pu se terminer. Réessayez, ou écrivez-nous depuis la page Support.', en: 'The connection could not finish. Try again, or write to us from the Support page.' },
  lien_invalide: { genre: 'error', fr: 'Ce retour de Meta n’est plus valable. Relancez la connexion.', en: 'This return from Meta is no longer valid. Start the connection again.' },
  // Une cause de l'échec, pas une issue : la seule que le client règle lui-même, la fenêtre d'un ordinateur annonçant le bon compte.
  plusieurs_comptes: { genre: 'error', fr: 'Votre compte Meta porte plusieurs numéros WhatsApp, et nous n’avons pas pu savoir lequel relier. Refaites la connexion depuis un ordinateur : là, Meta nous dit lequel.', en: 'Your Meta account has several WhatsApp numbers, and we could not tell which one to connect. Connect again from a computer: there, Meta tells us which one.' },
} as const satisfies Record<IssueRetour | 'plusieurs_comptes', { genre: 'success' | 'warning' | 'error'; fr: string; en: string }>;

/** L'onglet de départ retrouvé (téléphone) : douze relectures, une toutes les cinq secondes, puis plus rien. */
const RELECTURES_AU_RETOUR = 12;
const RELECTURE_MS = 5_000;

export default function ConnecterWhatsappPage() {
  return <AppShell active="accueil">{(session) => <ConnecterWhatsapp session={session} />}</AppShell>;
}

function ConnecterWhatsapp({ session }: { session: Session }) {
  const t = useT();
  const tenantId = session.tenantId;
  const isAdmin = session.role === 'admin';
  const [compte, setCompte] = useState<AccountStatusResponse | null>(null);
  const [avertissements, setAvertissements] = useState<string[]>([]);
  const api = useMemo(() => apiDeLaSession(tenantId), [tenantId]);

  // Sans le statut (une panne de l'API), l'écran reste utilisable : la question de la formule s'efface alors devant la
  // suite d'avant (jaune 1 de la relecture des lots 3b et 3c), au lieu d'attendre une lecture qui ne viendra pas.
  const [compteIllisible, setCompteIllisible] = useState(false);
  const chargerCompte = useCallback(() => {
    getAccountStatus(tenantId).then((c) => { setCompte(c); setCompteIllisible(false); }).catch(() => { setCompteIllisible(true); });
  }, [tenantId]);
  useEffect(() => { chargerCompte(); }, [chargerCompte]);

  // Une étape du tunnel de la Base (lot 19) : « Plus tard » tant que rien n'est connecté, « Continuer » ensuite, et les
  // deux mènent à la page finale. La mémoire de l'onglet garde la suite à travers le paiement d'un numéro fourni ; la
  // page finale l'efface.
  const [tunnel, setTunnel] = useState(false);
  useEffect(() => {
    let memoire: string | null = null;
    try { memoire = window.sessionStorage.getItem(CLE_SUITE); } catch { /* mémoire indisponible : l'adresse suffit */ }
    const oui = enSuiteDeDemarrage(window.location.search, memoire);
    if (oui) { try { window.sessionStorage.setItem(CLE_SUITE, SUITE_DEMARRER); } catch { /* idem */ } }
    setTunnel(oui);
  }, []);

  const connecte = compte?.hasNumber === true;
  // Sur téléphone, Meta peut rendre la main dans un AUTRE onglet : celui d'où l'on est parti gardait le parcours, muet, jusqu'à
  // un rechargement (essai de Julien, 2026-12-22). Il relit donc l'état chaque fois qu'il revient à l'écran, tant que rien
  // n'est relié. Pas sur ordinateur : la fenêtre de Meta y rend la main à la page elle-même.
  // La connexion peut finir juste après son retour : il relit encore pendant une minute.
  useEffect(() => {
    if (connecte || !estTelephone(window)) return;
    let encore = 0;
    const relire = () => { if (document.visibilityState === 'visible') { encore = RELECTURES_AU_RETOUR; chargerCompte(); } };
    const minuterie = window.setInterval(() => {
      if (encore <= 0 || document.visibilityState !== 'visible') return;
      encore -= 1;
      chargerCompte();
    }, RELECTURE_MS);
    document.addEventListener('visibilitychange', relire);
    window.addEventListener('pageshow', relire);
    return () => { window.clearInterval(minuterie); document.removeEventListener('visibilitychange', relire); window.removeEventListener('pageshow', relire); };
  }, [connecte, chargerCompte]);
  // Le numéro connecté, les réponses gardées dans l'onglet n'ont plus rien à reprendre (2026-12-17).
  useEffect(() => { if (connecte) oublierTunnel(tenantId); }, [connecte, tenantId]);
  // Meta a coupé la coexistence du numéro (`account_update`) : il reste à l'espace, et le parcours ci-dessous la refait.
  const coupee = connecte && typeof compte?.coexistenceCoupeeLe === 'string';

  // LA FORMULE D'ABORD (lot 3b, Julien, 2026-11-09) : un espace en Free, dans le tunnel, choisit sa formule avant son
  // numéro (`ChoixOffre`). Le retour de Stripe d'un Pro (`pro=recu`, `suiteApresPro`) dit l'essai commencé et ne repose
  // pas la question, même si le webhook n'a pas encore fait passer l'offre en Pro ; un paiement abandonné la repose. La
  // Free choisie est gardée dans l'onglet.
  const vue = useOffre(tenantId);
  const [proRetour, setProRetour] = useState<'recu' | 'abandon' | null>(null);
  const [formuleGardee, setFormuleGardee] = useState<'free' | 'pro' | null>(null);
  useEffect(() => {
    const r = new URLSearchParams(window.location.search).get('pro');
    const retour = r === 'recu' || r === 'abandon' ? r : null;
    setProRetour(retour);
    try {
      // La formule gardée vaut pour CET espace (jaune 3) ; un Pro payé ne revoit plus les cartes dans cet onglet, même si
      // la vue de l'offre, gardée une minute, dit encore Free le temps du webhook (jaune 4).
      if (retour === 'recu') window.sessionStorage.setItem(CLE_FORMULE, `${tenantId}:pro`);
      const g = window.sessionStorage.getItem(CLE_FORMULE);
      setFormuleGardee(g === `${tenantId}:free` ? 'free' : g === `${tenantId}:pro` ? 'pro' : null);
    } catch { /* mémoire indisponible : la question revient */ }
  }, [tenantId]);
  const [choisirFormule, setChoisirFormule] = useState(false);
  /**
   * L'essai sans carte ouvert d'ici (2026-12-17) : sa formule et sa fin, dites tout de suite par l'étape 1, pendant que
   * l'offre se relit. L'onglet rechargé, elles viennent de l'offre elle-même (`essaiEnCours`) : rien n'est gardé.
   */
  const router = useRouter();
  const [essaiOuvert, setEssaiOuvert] = useState<{ formule: 'pro' | 'solo'; finLe: string | null } | null>(null);
  const surEssai = (formule: 'pro' | 'solo', finLe: string | null) => {
    setEssaiOuvert({ formule, finLe });
    setChoisirFormule(false);
    void relireOffre(tenantId);
  };
  const essai = essaiOuvert ?? essaiEnCours(vue);
  const choisirFree = () => {
    try { window.sessionStorage.setItem(CLE_FORMULE, `${tenantId}:free`); } catch { /* idem */ }
    setFormuleGardee('free');
    // Un essai en attente vient d'être effacé (`ChoixOffre`) : l'étape ne le dit plus.
    setEssaiOuvert(null);
    setChoisirFormule(false);
  };
  /**
   * « Changer de formule » (Julien, 2026-12-17 : « il faut que je puisse revenir en arrière et éventuellement choisir
   * l'offre Pro ») : la Free gardée s'efface, et les quatre cartes reviennent, dans le tunnel de `/demarrer` comme hors de
   * lui. Une formule payée ne se défait pas d'ici : le bouton n'est offert qu'à une formule Free.
   */
  const changerFormule = () => {
    try { window.sessionStorage.removeItem(CLE_FORMULE); } catch { /* mémoire indisponible : la question revient quand même */ }
    setFormuleGardee(null);
    setChoisirFormule(true);
  };
  /**
   * L'étape 1 du tunnel, faite : la formule. Au retour de Stripe, le Pro est dit même si l'offre se lit encore Free le
   * temps du webhook ; elle remplace le bandeau « Votre formule Pro est souscrite » (Julien, 2026-11-17).
   */
  const offreDite = essai ? essai.formule : proRetour === 'recu' || formuleGardee === 'pro' ? 'pro' : vue?.offre;
  const formule = offreDite === undefined ? null
    // Un essai sans carte : rien n'est souscrit, l'étape dit l'essai et sa fin.
    : essai ? (essai.finLe === null
      // En attente du numéro (2026-12-18) : l'essai démarrera à sa connexion, la formule se change encore.
      ? t(`Formule ${nomDeLOffre(essai.formule, t)}, essai gratuit de ${joursDEssai(vue, essai.formule)} jours dès la connexion de votre numéro`,
        `${nomDeLOffre(essai.formule, t)} plan, ${joursDEssai(vue, essai.formule)}-day free trial from when your number is connected`)
      : t(`Formule ${nomDeLOffre(essai.formule, t)}, essai gratuit jusqu’au ${jourDeFin(essai.finLe, 'fr')}`,
        `${nomDeLOffre(essai.formule, t)} plan, free trial until ${jourDeFin(essai.finLe, 'en')}`))
      : offreDite === 'free'
        ? t('Formule Free choisie', 'Free plan chosen')
        : t(`Formule ${nomDeLOffre(offreDite, t)} souscrite`, `${nomDeLOffre(offreDite, t)} plan subscribed`);
  /** L'essai choisi attend la connexion du numéro (2026-12-18) : la formule se change encore, par les cartes. */
  const essaiEnAttente = essai !== null && essai.finLe === null;
  const formuleAChoisir = isAdmin && compte !== null && !connecte && vue !== undefined && vue !== null && proRetour !== 'recu'
    && (choisirFormule
      // « Changer de formule » : les cartes, en Free comme pendant un essai qui attend le numéro.
      ? vue.offre === 'free' || essaiEnAttente
      // Son agence a déjà choisi la formule d'un marchand ; l'espace d'une agence n'en achète pas.
      : tunnel && vue.agence === null && vue.offre === 'free' && formuleGardee === null && essaiOuvert === null);
  // L'essai lancé (le numéro connecté) : « Changer de formule » mène à la page Offre, où la formule se paie.
  const surChangerFormule = vue?.agence != null ? undefined : offreDite === 'free' || essaiEnAttente ? changerFormule : essai ? () => router.push('/offre') : undefined;
  // Le temps de lire le compte et l'offre, rien : ni la question, ni « Qui paie vos messages à Meta ? » qu'elle précède.
  const formuleEnLecture = tunnel && isAdmin && !connecte && ((compte === null && !compteIllisible) || vue === undefined);
  /** Le premier écran d'un espace neuf : le bonjour et la langue avant la formule ; « Changer de formule » ne les redit pas. */
  const premierEcran = formuleAChoisir && !choisirFormule;
  /** Après une connexion, par la carte chez Meta comme par la ligne du partenaire : ses avertissements, puis le compte relu. */
  const apresConnexion = (av: string[]) => { setAvertissements(av); chargerCompte(); };
  /** La fenêtre de Meta de la voie de la carte est ouverte : `QuiRegleMeta` ne laisse pas changer de voie (jaune du lot 3v-1). */
  const [fenetreCarte, setFenetreCarte] = useState(false);
  // L'espace d'une agence et celui de son marchand apportent leur numéro : le serveur leur refuse le numéro fourni.
  const sansNumeroFourni = vue?.agence != null;
  const parcours = (
    <ParcoursNumero
      tenantId={tenantId}
      api={api}
      choixInitial={null}
      retour="console"
      connecte={false}
      surConnexion={apresConnexion}
      surOccupe={setFenetreCarte}
      sansNumeroFourni={sansNumeroFourni}
    />
  );
  // Connecté avec un numéro fourni payé : l'abonnement se gère encore d'ici (jaune 1 de la relecture de la livraison B).
  // Résilié (lot 4) : un nouveau paiement rend le MÊME numéro, sans refaire la fenêtre de Meta.
  const [statut, setStatut] = useState<string | null>(null);
  const abonne = statut !== null;
  /** Le numéro connecté est-il le numéro fourni ? Seul ce numéro se réabonne (jaune 2 de la relecture du lot 4, A). */
  const [numeroFourniConnecte, setNumeroFourniConnecte] = useState(false);
  const [reabonnement, setReabonnement] = useState<{ enCours: boolean; erreur: string | null }>({ enCours: false, erreur: null });
  const seReabonner = async () => {
    setReabonnement({ enCours: true, erreur: null });
    try { window.location.assign((await api.payer('console')).url); } catch (err) {
      setReabonnement({ enCours: false, erreur: err instanceof Error ? err.message : t('Une erreur est survenue', 'Something went wrong') });
    }
  };
  useEffect(() => {
    if (!connecte || !isAdmin) return;
    api.etat().then((r) => {
      setStatut(r.etat.abonnement?.statut ?? null);
      const fourni = r.etat.fourni?.replace(/\D/g, '') ?? null;
      const chiffres = r.etat.connecte?.chiffres ?? null;
      setNumeroFourniConnecte(fourni !== null && chiffres !== null && (chiffres === '' || chiffres === fourni));
    }).catch(() => {});
  }, [connecte, isAdmin, api]);
  // Le retour de Meta après un départ par redirection (téléphone, 2026-12-21) : l'issue dans l'adresse, lue une fois, puis
  // retirée de l'adresse pour qu'un rechargement ne la redise pas.
  const [retourMeta, setRetourMeta] = useState<string | null>(null);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const issue = p.get('connexion');
    if (!issue) return;
    setRetourMeta(p.get('cause') === 'plusieurs_comptes' ? 'plusieurs_comptes' : issue);
    p.delete('connexion');
    p.delete('cause');
    const reste = p.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${reste ? `?${reste}` : ''}`);
  }, []);
  // La mesure de l'inscription s'arrête au numéro : un espace déjà connecté n'est plus un visiteur, et ne la voit jamais.
  // Relié sous les yeux de la personne, ou au retour de Meta sur un téléphone, c'est l'étape `numero_connecte`.
  const connecteAvant = useRef<boolean | null>(null);
  const [vientDeConnecter, setVientDeConnecter] = useState(false);
  useEffect(() => {
    if (compte === null) return;
    const deRetour = connecteAvant.current === null && (retourMeta === 'ok' || retourMeta === 'a_activer');
    if (connecte && (connecteAvant.current === false || deRetour)) {
      setVientDeConnecter(true);
      noterEtape('numero_connecte');
    }
    connecteAvant.current = connecte;
  }, [compte, connecte, retourMeta]);
  const devise = vue?.devise.code ?? 'eur';
  const prixNumero = prixEn(TARIFS_HT[devise].numero.mois, devise);
  const messageRetour = retourMeta === null ? null : RETOUR_META[retourMeta as keyof typeof RETOUR_META] ?? RETOUR_META.echec;
  return (
    <div className={`mx-auto ${formuleAChoisir ? 'max-w-liste' : 'max-w-formulaire'}`}>
      {premierEcran && <AccueilTunnel />}
      {/* Le temps de lire l'offre, pas de titre : le bonjour viendrait ensuite le pousser vers le bas. */}
      {!formuleEnLecture && <TitrePage>{t('Connecter WhatsApp', 'Connect WhatsApp')}</TitrePage>}
      {messageRetour && (
        <div className="mt-4"><MbaNotice kind={messageRetour.genre} testid="retour-meta">{t(messageRetour.fr, messageRetour.en)}</MbaNotice></div>
      )}
      {/* La langue des e-mails suit celle de la console, comme depuis la planète ; pas pour une session d'observation. */}
      {premierEcran && <ChoixLangue enLigne onChoisir={(l) => { if (!session.observation) void ecrirePreferencesEmails(tenantId, { langue: l }).catch(() => {}); }} />}
      {!premierEcran && !formuleEnLecture && <IntroPage>
        {sansNumeroFourni
          ? t('Reliez votre numéro WhatsApp à votre espace.', 'Link your WhatsApp number to your workspace.')
          : t('Un numéro WhatsApp pour votre espace : le vôtre, ou un numéro que nous vous fournissons.', 'A WhatsApp number for your workspace: yours, or one we provide.')}
      </IntroPage>}
      {proRetour === 'abandon' && formuleAChoisir && (
        <div className="mt-4"><MbaNotice kind="warning" testid="essai-pro-abandonne">
          {t('Paiement abandonné : rien n’a été prélevé. Choisissez votre formule.', 'Payment cancelled: nothing was charged. Choose your plan.')}
        </MbaNotice></div>
      )}

      {connecte ? (
        <div data-testid={coupee ? 'numero-coupe' : 'numero-connecte'} className="mt-6 rounded-carte border border-ink-200 bg-white p-5">
          <div className="text-lg font-semibold text-ink-900">
            {coupee
              ? t('Meta a coupé la liaison avec votre application WhatsApp Business', 'Meta cut the link with your WhatsApp Business app')
              : t('Votre numéro WhatsApp est connecté', 'Your WhatsApp number is connected')}
          </div>
          <p className="mt-1 text-sm text-ink-500"><bdi dir="ltr">{compte?.number ?? ''}</bdi></p>
          {!coupee && <RepriseHistorique etat={compte?.historiqueWhatsapp} />}
          {coupee && compte?.coexistenceCoupureCause && (
            <p data-testid="cause-coupure" className="mt-2 text-sm text-ink-700">{t(compte.coexistenceCoupureCause.fr, compte.coexistenceCoupureCause.en)}</p>
          )}
          {coupee && (
            <p className="mt-2 text-sm text-ink-700">
              {t(
                'Aucun message WhatsApp ne part. Ouvrez l’application WhatsApp Business sur votre téléphone, puis gardez-la de nouveau ci-dessous, comme la première fois : les campagnes en pause reprennent dès que la liaison est refaite, sauf si Meta crée un nouveau compte (vérifiez alors vos modèles, puis relancez vos campagnes).',
                'No WhatsApp message goes out. Open the WhatsApp Business app on your phone, then keep it again below, as the first time: paused campaigns resume as soon as the link is back, unless Meta creates a new account (then check your templates and restart your campaigns).',
              )}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-4">
            {tunnel ? (
              <Link href="/demarrer" className={classesBouton('principal', 'petite')} data-testid="numero-continuer">{t('Continuer', 'Continue')}</Link>
            ) : (
              <Link href="/accueil" className="inline-block text-sm font-semibold text-ink-900 underline">{t('Retour à l’accueil', 'Back to home')}</Link>
            )}
            {statut === 'resilie' && numeroFourniConnecte ? (
              <Bouton type="button" taille="petite" enCours={reabonnement.enCours} disabled={reabonnement.enCours} onClick={() => { void seReabonner(); }} data-testid="se-reabonner">
                {t(`Se réabonner (${prixNumero} HT par mois)`, `Renew (${prixNumero} excl. VAT per month)`)}
              </Bouton>
            ) : abonne && <BoutonPortail api={api} />}
            {reabonnement.erreur && <span className="text-xs text-danger-700">{reabonnement.erreur}</span>}
          </div>
        </div>
      ) : !isAdmin ? (
        <p className="mt-6 text-sm text-ink-500">{t('Réservé aux admins de l’espace.', 'Workspace admins only.')}</p>
      ) : formuleEnLecture ? null : formuleAChoisir && vue ? (
        <ChoixOffre tenantId={tenantId} vue={vue} surFree={choisirFree} surEssai={surEssai} />
      ) : (
        <QuiRegleMeta
          tenantId={tenantId} admin lieu="connecter" formule={formule} api={api} surConnexion={apresConnexion} occupe={fenetreCarte}
          formuleFree={offreDite === 'free'} surChangerFormule={surChangerFormule}
        >
          {parcours}
        </QuiRegleMeta>
      )}
      {connecte && (
        <QuiRegleMeta tenantId={tenantId} admin={isAdmin} lieu="connecter" connecte occupe={fenetreCarte} avecApplication={compte?.coexistence === true}>
          {isAdmin && parcours}
        </QuiRegleMeta>
      )}

      {tunnel && !connecte && !formuleEnLecture && (
        <Link href="/demarrer" className="mt-6 inline-block text-sm font-semibold text-ink-900 underline" data-testid="numero-plus-tard">
          {t('Plus tard', 'Later')}
        </Link>
      )}

      {avertissements.length > 0 && (
        <p data-testid="avertissements-connexion" className="mt-4 rounded-controle bg-alerte-50 px-3 py-2 text-xs text-alerte-700">
          {t('À savoir', 'Note')} : {avertissements.join(' · ')}
        </p>
      )}
      {isAdmin && compte !== null && (!connecte || vientDeConnecter) && <MesureEntree page="/connecter-whatsapp" />}
    </div>
  );
}
