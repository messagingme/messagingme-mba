'use client';

import { ValidationConnexion, VALIDATION_BOUTON } from '@/components/ValidationConnexion';
import { AideErreurMeta } from '@/components/AideErreurMeta';
import { ContactPerdu } from '@/components/ContactPerdu';
import { FiniChezMeta, useFiniChezMeta } from '@/components/FiniChezMeta';
import { ConseilOrdinateur } from '@/components/ConseilOrdinateur';
import { EcrireAuSupport } from '@/components/EcrireAuSupport';
import { ModeOperatoire } from '@/components/ModeOperatoire';
import { casDuModeOperatoire } from '@/lib/partage/mode-operatoire';
import { useEffect, useId, useReducer, useRef, useState, type ReactNode } from 'react';
import { Bouton, classesBouton, type TailleBouton } from '@/components/Bouton';
import { BoutonFenetreMeta, REPRENDRE_CONNEXION } from '@/components/BoutonFenetreMeta';
import { AideSousLeBouton } from '@/components/AideParWhatsApp';
import { Icone } from '@/components/Icone';
import { useLocale, useT } from '@/lib/i18n';
import { redirectionPossible, useConnexionNumero, useSignalerPageOuverte } from '@/lib/connexion-numero';
import type { ApiConnexionNumero } from '@/lib/api/connexion-numero';
import { COEXISTENCE_BOUTON, COEXISTENCE_PHRASES, FENETRE_BLOQUEE, REDIRECTION_BOUTON } from '@/lib/fenetre-meta';
import { repriseDuNumeroFourni, varianteDuNumeroFourni, type VarianteNumeroFourni } from '@/lib/lien-numero';
import { ETAPES_NUMERO_FOURNI, SI_SEUL_TEXT_MESSAGE } from '@/lib/partage/etapes-numero-fourni';
import { PREREQUIS_META } from '@/lib/partage/etapes-meta';
import { ETAPES_COMPTE_FOURNI } from '@/lib/partage/etapes-application';
import { AIDE_GARDER_APPLICATION, AIDE_NUMERO_FOURNI } from '@/lib/partage/aide-connexion';
import { TARIFS_HT, type Devise } from '@/lib/partage/devises';
import { prixEn } from '@/lib/prix';
import { CarteDeChoix } from '@/components/CarteDeChoix';
import { FenetreCompteMeta, FenetreNomAffiche } from '@/components/FenetresExplication';
import { IphoneWhatsAppBusiness } from '@/components/MaquettesTelephone';
import {
  prixDuNumero, type DestinationNumeroFourni, type FiliereNumero, type ModeNumero,
} from '@/lib/partage/parcours-numero';
import {
  QUESTIONS_NUMERO_INITIALES, rejouer, repondreAuxQuestionsNumero, reponsesDeLEtat, reponsesDesQuestionsNumero,
  type VarianteDeploiementNumero,
} from '@/lib/parcours-numero';
import { garderTunnel, lireTunnel } from '@/lib/tunnel-garde';
import { QrApplication } from '@/components/QrApplication';
import { TESTID_TUNNEL } from '@/lib/partage/tunnel-csm';
import { annoncerEtape, etapeAffichee } from '@/lib/tunnel-annonce';
import { contexteDeclare, ECRIRE_SUPPORT_EVENT } from '@/lib/support-connexion';
import {
  BULLE_WHATSAPP_BUSINESS, CARTES_MEME_NUMERO, DEPLOIEMENT_SECOND, GARDER_APPLICATION_COURT, HISTORIQUE_A_ACCEPTER, NOM_AFFICHE, NUMERO_VU, ETAPES_A_VENIR, ISSUE_FOURNI, ISSUE_FOURNI_APPLICATION, ISSUE_INSTALLER, LOGO_WHATSAPP_BUSINESS, PRIX_NUMERO_FOURNI,
  MAGASINS_APPLICATION, META_BUSINESS_URL, NOTE_CARTE_APPLICATION, NOTE_INSTALLER_APPLICATION, NUMERO_LIGNE_MIEN, PREREQUIS_LIGNE, QUESTION_APPLICATION,
  QUESTION_COMPTE, QUESTION_DEPLOIEMENT, QUESTION_FOURNIR, QUESTION_HISTORIQUE, QUESTION_MEME_NUMERO, QUESTION_NUMERO, QUESTION_SERT, SUITE_FOURNI_APPLICATION,
  precisionHistorique, WHATSAPP_ORDINAIRE,
} from '@/lib/questions-numero';

/**
 * « Avant de commencer, chez Meta » : les conditions d'une fenêtre de Meta, numérotées. Le parcours le pose avant ses
 * fenêtres, et la voie « J’utilise un numéro existant » du Crédit WhatsApp aussi (`QuiRegleMeta`), depuis les mêmes sources.
 */
export function EncadreChezMeta({ prerequis }: { prerequis: ReadonlyArray<{ readonly fr: string; readonly en: string }> }) {
  const t = useT();
  return (
    <div data-testid="prerequis-meta" className="mt-6 rounded-carte border border-ink-200 bg-ink-50 p-5">
      <div className="text-sm font-semibold text-ink-900">{t('Avant de commencer, chez Meta', 'Before you start, at Meta')}</div>
      <ol className="mt-2 list-decimal space-y-1 ps-5 text-sm text-ink-700">
        {prerequis.map((e) => <li key={e.fr}>{t(e.fr, e.en)}</li>)}
      </ol>
    </div>
  );
}

/** Amène un bloc à l'écran, sans animation si la personne l'a demandé. */
function amenerALEcran(bloc: HTMLElement | null): void {
  const sansAnimation = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  bloc?.scrollIntoView({ behavior: sansAnimation ? 'auto' : 'smooth', block: 'nearest' });
}

/**
 * LE PARCOURS DE CONNEXION DU NUMÉRO (lot 3b, sorti de `/connecter-whatsapp` au lot 3c pour servir aussi `/brancher`).
 *
 * Sans choix déjà fait, il pose d'abord les questions du tunnel de la vitrine (2026-10-30, `@/lib/questions-numero`) :
 * « Avez-vous un compte Meta Business ? », dont les trois réponses mènent à la question de l'application (Julien,
 * 2026-12-17 : avec un compte, certains veulent garder leur application, et « Oui » ne leur montrait que l'API). Oui
 * (qui l'utilise y a un numéro, Julien, 2026-12-17) : « Voulez-vous utiliser ce
 * numéro-là ? » (le cas 4), dont Oui la garde ; Non : comment utiliser WhatsApp, l'application (un 2e compte) menant à
 * « Souhaitez-vous qu'on vous fournisse un numéro ? » : Oui, un numéro de chez nous mis DANS l'application
 * (`fourni_application`), Non, un numéro à soi qu'on y installe ; les deux la gardent ensuite. Non ne la fait plus télécharger (Julien, 2026-11-12) :
 * comment utiliser WhatsApp, l'API menant à la même question (2026-12-17) : Oui, un numéro de chez nous, relié par la
 * fenêtre de Meta, qui crée le compte en chemin ; Non merci, son numéro en numéro API. Un numéro qui sert dans WhatsApp,
 * l'application ordinaire, passe dans WhatsApp Business et se garde, jamais vers un autre numéro. La carte s'affiche sous
 * la question. Plus aucune voie par QR code. « Qui paie vos messages à Meta ? »
 * vient avant, posée par la page (`QuiRegleMeta`, lot B du Crédit WhatsApp) : ce guide est la voie de la carte chez Meta,
 * et chaque voie qui garde l'application le dit (`NOTE_CARTE_APPLICATION`).
 *
 * Les trois choix où elles mènent. « Oui, Messaging Me fournit un numéro » : un numéro de notre réserve s'affiche ; le client le
 * tape dans la fenêtre de Meta, et reçoit le code par l'appel, l'étape `insiste` mise en gras (lot 2c, décision de
 * Julien du 2026-11-09) ; le SMS seulement si la fenêtre ne propose rien d'autre (la ligne fixe le lit à voix haute).
 * Notre Asterisk capte le code dans les deux cas, et le parcours l'affiche pour qu'il le recopie. Les étapes affichées sont
 * celles que Claude redit (`ETAPES_NUMERO_FOURNI`, essai réel 99). « Non merci, je fournis moi-même un numéro » : la fenêtre de Meta.
 * « Ouvrir la fenêtre de Meta » de la carte qui garde l'application (Julien, 2026-11-17, lot 5 ; « Garder mon application
 * WhatsApp Business » avant) : la même fenêtre en coexistence (plan 2026-10-24), le numéro reste dans
 * l'application.
 *
 * Il ne connaît pas son autorité : `api` est celle de la session de la console ou celle du lien de Claude Code
 * (`@/lib/api/connexion-numero`). La page décide de ce qu'on voit une fois le numéro connecté.
 *
 * ⚠️ EN v4, RIEN NE FAIT SAUTER L'ÉCRAN DU NUMÉRO DE LA FENÊTRE DE META (mesuré le 2026-10-06) : le client y tape donc
 * le numéro, d'où les consignes. La fenêtre vérifie le code, puis la suite actuelle relie et active le numéro.
 */
export function ParcoursNumero({ tenantId, api, choixInitial, connecte, retour, surConnexion, filiere = 'api', parLaLigne = false, surOccupe, sansNumeroFourni = false, ia = null, auRetour = false }: {
  tenantId: string;
  api: ApiConnexionNumero;
  /**
   * La fenêtre de Meta de ce parcours s'ouvre ou se ferme (jaune de la relecture du lot 3v-1) : `QuiRegleMeta` ferme alors
   * les gestes qui démonteraient ce parcours, et avec lui la connexion en cours. Un setter d'état, d'identité stable.
   */
  surOccupe?: (occupe: boolean) => void;
  /** Le nom de l'IA qui a donné le lien, une fois le lien accepté par le serveur ; `null` : « votre IA ». */
  ia?: string | null;
  /**
   * L'onglet revient de chez Meta sans être allé au bout (téléphone, page du lien) : « Reprendre la connexion » et les étapes
   * passent en tête, sous le message du retour (Julien, 2026-12-29). Une autre réponse rend l'ordre du premier départ.
   */
  auRetour?: boolean;
  /** L'espace d'une agence ou de son marchand, un lien sans vente : aucun numéro n'est fourni, la question ne se pose pas (0367). */
  sansNumeroFourni?: boolean;
  /**
   * Le numéro fourni du Crédit WhatsApp (« J’ai besoin d’un numéro », lot 3v) : la fenêtre de Meta s'ouvre avec la solution du
   * partenaire, que la configuration ne rend qu'à un espace qui a droit à la ligne, et la fin passe par la ligne
   * (`connect({ parLaLigne: true })`). Seulement avec `choixInitial` à `fourni`, jamais `fourni_application`.
   * `si-ouverte` (le lien de Claude, `/brancher`, lot 3v-2b) : la même fenêtre dès que la configuration rend la solution
   * du partenaire (l'option payée, aucun numéro), en `apporte` comme en `fourni`, jamais en gardant l'application.
   */
  parLaLigne?: boolean | 'si-ouverte';
  /**
   * `application` : la filière de l'application WhatsApp Business (2026-10-22), ouverte par le lien de Claude Code. Le
   * numéro se relie par un QR code scanné depuis le téléphone, à la place de la fenêtre de Meta. Absente : l'API.
   */
  filiere?: FiliereNumero;
  /** Où Stripe renvoie après le paiement : cette page-ci (`/brancher` ou `/connecter-whatsapp`). */
  retour: 'brancher' | 'console';
  /** Le choix déjà fait (le mode que porte un lien), ou `null` pour poser d'abord les questions : la console, un lien sans mode. */
  choixInitial: ModeNumero | null;
  /** Le numéro est connecté : la lecture du code s'arrête. */
  connecte: boolean;
  /** La fenêtre de Meta a relié le compte : ses avertissements, à afficher par la page. */
  surConnexion(avertissements: string[]): void;
}) {
  const t = useT();
  // Les questions (`choixInitial` nul : la console, un lien sans mode) reprennent l'issue gardée dans l'onglet (`tunnel-garde.ts`, 2026-12-17) ; un lien à mode porte la sienne.
  const [choix, setChoix] = useState<ModeNumero | null>(() => choixInitial ?? lireTunnel(tenantId)?.choix ?? null);
  const [numero, setNumero] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  /** L'application WhatsApp a appelé le numéro fourni, hors de la voie de l'application (2026-11-17). */
  const [appelApplication, setAppelApplication] = useState(false);
  const [copie, setCopie] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  /** L'abonnement du numéro (lot 3c) : `undefined` tant qu'il n'est pas lu (ou sur une API sans la route). */
  const [abonnement, setAbonnement] = useState<{ statut: string } | null | undefined>(undefined);
  /** Retour de la page de Stripe (`?abonnement=recu`) : la confirmation arrive par le webhook, on ne repaie pas. */
  const [paiementRecu, setPaiementRecu] = useState(false);
  /** Le numéro vient d'être rendu (« Abandonner ») alors que l'abonnement court : il ne se « prépare » pas. */
  const [rendu, setRendu] = useState(false);
  /** La fin de l'abonnement est programmée à la fin de la période payée (lot 4, livraison B). */
  const [finProgrammee, setFinProgrammee] = useState(false);
  /** Un Pro vivant inclut le numéro (lot 6, B2b) : il s'obtient sans payer. Faux tant qu'il n'est pas lu. */
  const [inclus, setInclus] = useState(false);
  /** Le Pro est en essai (lot 2 du 2026-11-17) : le numéro se paie, et se déduit du premier mois de Pro. */
  const [essaiPro, setEssaiPro] = useState(false);
  /** La devise de l'espace, celle du paiement du numéro ; l'euro tant qu'elle n'est pas lue, et sur une API d'avant elle. */
  const [devise, setDevise] = useState<Devise>('eur');
  /** Filière application, numéro fourni : le QR code s'affiche une fois le compte créé dans l'application. */
  const [qrDemande, setQrDemande] = useState(false);
  /** « Qu'est-ce qu'un compte Meta Business ? » ouverte (lot 2, 2026-12-17). */
  const [fenetreCompte, setFenetreCompte] = useState(false);
  /** « Écrivez-nous » ouverte (lot 4 du tunnel) : par le lien sous l'issue, ou par celui de la bulle d'aide. */
  const [ecrire, setEcrire] = useState(false);
  const { locale } = useLocale();
  /** « Reprendre vos conversations récentes ? » : sa réponse, `null` tant qu'elle n'est pas donnée. */
  const [reprise, setReprise] = useState<'oui' | 'non' | null>(() => (auRetour ? lireTunnel(tenantId)?.historique ?? null : null));
  const [repriseEnTete, setRepriseEnTete] = useState(auRetour);
  /**
   * Le questionnaire est un seul état valide. Le réducteur possède l'ordre des questions et retire toute ancienne
   * descendance quand une réponse parente change ; le rendu ne remet plus sept états indépendants à zéro.
   */
  const [questions, repondre] = useReducer(repondreAuxQuestionsNumero, QUESTIONS_NUMERO_INITIALES,
    (init) => (choixInitial === null ? rejouer(lireTunnel(tenantId)?.reponses ?? []) : init));
  // Chaque réponse et chaque issue, gardées dans l'onglet tant que le numéro n'est pas connecté (Julien, 2026-12-17 : la
  // page Support et retour faisaient tout recommencer).
  useEffect(() => {
    if (choixInitial === null && !connecte) garderTunnel(tenantId, { reponses: reponsesDeLEtat(questions), choix });
  }, [choixInitial, connecte, tenantId, questions, choix]);
  const {
    compte, application: appli, memeNumero, deploiement, fournir, numero: numeroPerso, sert,
  } = reponsesDesQuestionsNumero(questions);
  // Sans numéro à fournir, « Souhaitez-vous qu'on vous fournisse un numéro ? » a sa réponse, et ne se pose pas. Un effet :
  // l'offre peut n'être lue qu'après la réponse d'avant (ou une réponse gardée dans l'onglet), et la suite resterait fermée.
  useEffect(() => {
    if (!sansNumeroFourni) return;
    if (deploiement === 'application' && fournir === null) repondre({ question: 'fournir', reponse: 'non' });
    if (deploiement === 'api' && numeroPerso === null) repondre({ question: 'numero', reponse: 'non' });
  }, [sansNumeroFourni, deploiement, fournir, numeroPerso]);
  /**
   * Une réponse, et la suite qu'elle ouvre sous les questions (suivi du lot 1, Julien, 2026-12-17 : « question redondante »,
   * puis « toute l'étape 2 disparaît »). La dernière réponse ouvre l'issue directement, sans carte qui la redemande :
   * « Oui, Messaging Me fournit un numéro » le numéro fourni ; sur l'API, « Non merci » pose d'abord où sert déjà ce
   * numéro (Julien, 2026-12-17), dont la réponse ouvre la fenêtre de Meta (libre) ou garde l'application (WhatsApp
   * Business, ou WhatsApp, qu'on installe d'abord). Toute autre réponse efface l'issue ouverte : sa suite a changé.
   */
  const repondreA = (action: Parameters<typeof repondre>[0]) => {
    setRepriseEnTete(false);
    repondre(action);
    if (action.question === 'numero' && action.reponse === 'oui') choisirFourni();
    else if (action.question === 'sert') setChoix(action.reponse === 'libre' ? 'apporte' : 'coexistence');
    else if (action.question === 'fournir' && action.reponse === 'oui') {
      setChoix(null);
      choisirFourniApplication();
    } else setChoix(null);
  };
  /**
   * L'étape affichée, annoncée au panneau du CSM (4.5, décision de Julien : il accompagne la page question par question).
   * Un événement de fenêtre : la page ne connaît pas le panneau, qui la transmet quand il l'accompagne, une fois par étape.
   * À CHAQUE RENDU, avec ce qui se clique à l'écran, lu à l'écran (essai 372 : le CSM a décrit un bouton « payer » que la
   * carte n'affichait pas) ; elle ne repart que si cela a changé (`annonce`). Rien ne part pendant un geste (le numéro
   * remis à zéro le temps d'en obtenir un autre), ni tant que la carte du numéro fourni n'a pas lu son état : elle montre
   * « Obtenir mon numéro » en attendant de savoir s'il faut payer (relecture de l'essai 372 ; le délai du panneau n'est
   * qu'un filet, une lecture lente le dépasse).
   */
  const annonce = useRef('');
  useEffect(() => {
    if (enCours || ((choix === 'fourni' || choix === 'fourni_application') && numero === null && abonnement === undefined)) return;
    annonce.current = annoncerEtape(etapeAffichee(questions, choix, t, reprise === null ? historique : null), annonce.current);
  });
  /**
   * L'issue ouverte par une réponse vient à l'écran, sous les questions (suivi du lot 1) : rien au chargement, ni sur le
   * lien de Claude, qui arrive avec son choix.
   */
  const suite = useRef<HTMLDivElement>(null);
  const choixVu = useRef(choix);
  useEffect(() => {
    if (choixInitial !== null || choix === null || choix === choixVu.current) { choixVu.current = choix; return; }
    choixVu.current = choix;
    const sansAnimation = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    suite.current?.scrollIntoView({ behavior: sansAnimation ? 'auto' : 'smooth', block: 'nearest' });
  }, [choix, choixInitial]);
  /**
   * Retient la voie chez le serveur (lot 3 du 2026-11-17) : le code de l'application ne se montre que sur la voie de
   * l'application (la garde du lot 1). Un lien qui porte son mode arrive avec sa voie retenue, et ne passe pas par ici.
   */
  const retenir = (destination: DestinationNumeroFourni): Promise<unknown> => Promise.resolve(api.retenirDestination?.(destination));
  /**
   * Ouvre le numéro fourni par la fenêtre de Meta, et le garde pour le retour de Stripe et le rechargement
   * (`varianteGardee`). Sans attendre la voie : sur la fenêtre de Meta, un échec ne cache aucun code.
   */
  const choisirFourni = () => { void retenir('api').catch(() => {}); garderVariante(tenantId, 'fourni'); setChoix('fourni'); };
  /**
   * Ouvre le numéro fourni mis DANS l'application WhatsApp Business, puis gardée (lot 3 du 2026-11-17). 🔴 La voie est
   * retenue AVANT d'avancer (relecture du lot 3) : sans elle, la garde du lot 1 cacherait le code de l'application, et la
   * page l'attendrait sans fin, numéro payé. Un refus (une API d'avant la route, le réseau) se dit, et rien n'avance.
   */
  const choisirFourniApplication = () => {
    setErreur(null);
    void retenir('application').then(
      () => { garderVariante(tenantId, 'fourni_application'); setChoix('fourni_application'); },
      () => setErreur(t(
        'Ce choix n’a pas pu être enregistré. Réessayez dans quelques minutes.',
        'This choice could not be saved. Try again in a few minutes.',
      )),
    );
  };
  const application = filiere === 'application';
  /** Le numéro fourni, saisi dans la fenêtre de Meta (`fourni`) ou mis dans l'application WhatsApp Business (plan 2026-10-31). */
  const fourni = choix === 'fourni' || choix === 'fourni_application';
  /** Le numéro fourni va dans l'application : relié par le QR code (filière application), ou gardé en coexistence. */
  const dansApplication = application || choix === 'fourni_application';
  const connexion = useConnexionNumero(tenantId, api, surConnexion);
  /**
   * L'issue ouverte sous les questions. La carte qui garde l'application s'affiche aussi SANS issue notée : « Oui » à
   * « Voulez-vous utiliser ce numéro-là ? », ou l'application à installer pour un numéro à soi. C'est la même issue
   * (`coexistence`) pour le panneau de Meta et pour « Écrivez-nous ».
   */
  const issue = choix ?? (memeNumero === 'oui' || (deploiement === 'application' && fournir === 'non') ? 'coexistence' : null);
  /**
   * La reprise des anciennes conversations, quand la question se pose : un numéro qui sert DÉJÀ dans l'application et la
   * garde. Un numéro à y installer, ou fourni par nous, n'a rien à reprendre.
   */
  const historique = choix === 'coexistence' || (choix === null && memeNumero === 'oui') ? connexion.cfg?.historique ?? null : null;
  const attendReprise = historique !== null && reprise === null;
  // Sur téléphone, l'onglet lui-même part chez Meta (redirection) : le bouton le dit, il n'ouvre pas de fenêtre.
  const [redirection] = useState(redirectionPossible);
  const reprendreEnTete = repriseEnTete && redirection && issue === 'coexistence' && !attendReprise;
  /**
   * Chaque nouvelle question vient à l'écran (Julien, 2026-11-17, lot 4 : « on est obligé de scroller à la main ») : le
   * dernier élément de l'arbre, après chaque réponse, sans animation pour qui la refuse. Rien au chargement. 🔴 Ni au retour
   * de Meta : les réponses rejouées emmèneraient la page loin du bouton, qui est en tête.
   */
  const arbre = useRef<HTMLDivElement>(null);
  const reponses = [compte, appli, memeNumero, deploiement, fournir, numeroPerso].join('|');
  useEffect(() => {
    if (compte === null || reprendreEnTete) return;
    const dernier = arbre.current?.lastElementChild;
    if (!(dernier instanceof HTMLElement)) return;
    const sansAnimation = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    dernier.scrollIntoView({ behavior: sansAnimation ? 'auto' : 'smooth', block: 'nearest' });
  }, [reponses, compte, reprendreEnTete]);
  const questionReprise = useRef<HTMLDivElement>(null);
  const carteOuverte = useRef<HTMLDivElement>(null);
  // La réponse donnée, la carte de la fenêtre de Meta vient à l'écran, comme après chaque question.
  useEffect(() => { if (reprise !== null) amenerALEcran(carteOuverte.current); }, [reprise]);
  // Posée depuis « Garder mon application », sous l'erreur de Meta en bas de page, la question s'ouvre plus haut.
  const apresErreurMeta = connexion.erreurMeta !== null;
  useEffect(() => { if (attendReprise && apresErreurMeta) amenerALEcran(questionReprise.current); }, [attendReprise, apresErreurMeta]);
  // La page de connexion montrée sans numéro relié (le parcours disséqué) : `/brancher`, `/connecter-whatsapp`.
  useSignalerPageOuverte(tenantId, api, !connecte);
  /** Tout est fait chez Meta et rien n'est relié ici ; jamais pendant qu'une fenêtre de cette page est en cours. */
  const finiChezMeta = useFiniChezMeta(tenantId, api, !connecte && !connexion.busy);
  /** La session de la console seule sait écrire au support (`ApiConnexionNumero.ecrireAuSupport`, lot 4 du tunnel). */
  const ecrireAuSupport = api.ecrireAuSupport?.bind(api);
  // Le lien « la page Support » de la bulle d'aide ouvre la fenêtre au lieu de quitter la page : cet écran prend
  // l'événement (`preventDefault`), une fois une issue ouverte. Avant, le lien mène à la page Support, comme partout.
  const peutEcrire = ecrireAuSupport !== undefined && issue !== null;
  useEffect(() => {
    if (!peutEcrire) return;
    const ouvrir = (e: Event) => { e.preventDefault(); setEcrire(true); };
    window.addEventListener(ECRIRE_SUPPORT_EVENT, ouvrir);
    return () => window.removeEventListener(ECRIRE_SUPPORT_EVENT, ouvrir);
  }, [peutEcrire]);
  const ligne = parLaLigne === true || (parLaLigne === 'si-ouverte' && filiere === 'api'
    && (connexion.cfg?.solutionId ?? null) !== null && (choix === 'apporte' || choix === 'fourni'));
  /**
   * « Dans la fenêtre de Meta » (lot 3 du tunnel) : le panneau s'ouvre avec la fenêtre, reste après un échec pour
   * réessayer guidé, se ferme à la connexion ou par « Masquer » ; « Revoir les étapes de Meta » le rouvre. Pas pour la
   * ligne de crédit, dont la fenêtre diffère (`casDuModeOperatoire`).
   */
  const casMeta = filiere === 'api' ? casDuModeOperatoire(issue, ligne) : null;
  const [panneauMeta, setPanneauMeta] = useState(false);
  useEffect(() => { if (connexion.busy) setPanneauMeta(true); }, [connexion.busy]);
  // Masqué, il revient une fois au bout de dix minutes : c'est là que l'aide compte. Son propre effet : la fin de
  // `toujoursLa`, quand le serveur valide, ne le rouvre pas.
  useEffect(() => { if (connexion.toujoursLa) setPanneauMeta(true); }, [connexion.toujoursLa]);
  useEffect(() => { if (connecte) setPanneauMeta(false); }, [connecte]);
  // Une autre réponse change le cas : l'ancien panneau ne reste pas affiché sans qu'on l'ait demandé.
  useEffect(() => { setPanneauMeta(false); }, [casMeta]);
  /** Le lien de Claude, la configuration pas encore lue : ni les conditions de la carte, ni celles de la ligne. */
  const conditionsEnLecture = parLaLigne === 'si-ouverte' && connexion.cfg === null;
  useEffect(() => { surOccupe?.(connexion.busy); }, [connexion.busy, surOccupe]);
  useEffect(() => () => { surOccupe?.(false); }, [surOccupe]);
  /**
   * La course d'un geste et d'une lecture (jaune 5 de la relecture de la livraison B) : une lecture partie AVANT
   * « Remplacer » revient avec l'ancien numéro ou son code. Chaque geste change de génération à son début et à sa fin,
   * et une lecture n'est appliquée que si la génération n'a pas bougé depuis son départ ni un geste n'est en cours.
   */
  const generation = useRef(0);
  const enGeste = useRef(false);
  const fraiche = (depart: number) => depart === generation.current && !enGeste.current;

  useEffect(() => {
    const recu = new URLSearchParams(window.location.search).get('abonnement') === 'recu';
    setPaiementRecu(recu);
    // Retour de Stripe : le client vient de payer le numéro fourni, il ne le rechoisit pas ; une autre issue gardée
    // dans l'onglet ne l'emporte pas sur ce paiement.
    if (recu) setChoix((c) => (c === 'fourni' || c === 'fourni_application' ? c : varianteGardee(tenantId)));
  }, []);

  // Tant qu'un numéro fourni n'est pas là, l'abonnement et le numéro se relisent : le webhook les écrit ensemble.
  useEffect(() => {
    if (!fourni || numero !== null || connecte) return undefined;
    let vivant = true;
    const lire = () => {
      const depart = generation.current;
      api.etat().then((r) => {
        if (!vivant || !fraiche(depart)) return;
        setAbonnement(r.etat.abonnement);
        setInclus(r.etat.inclusDansLePro === true);
        setEssaiPro(r.etat.essaiPro === true);
        setDevise(r.etat.devise ?? 'eur');
        if (r.etat.fourni) { setNumero(r.etat.fourni); setCode(r.etat.code?.code ?? null); }
      }).catch(() => {});
    };
    lire();
    const minuterie = setInterval(lire, INTERVALLE_CODE_MS);
    return () => { vivant = false; clearInterval(minuterie); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choix, numero, connecte, tenantId]);

  // Au retour sur la page (rechargement, onglet rouvert), un numéro déjà attribué reprend où il en était, sauf sur un lien
  // de coexistence (`repriseDuNumeroFourni`). Une API qui n'a pas encore la route rend une erreur : le parcours reste au
  // choix, sans message.
  useEffect(() => {
    const depart = generation.current;
    const lectureEtat = api.etat().then((r) => r.etat, () => null);
    // La voie retenue par le serveur décide de la reprise (2026-12-25) : la mémoire du navigateur n'est qu'un repli.
    Promise.all([api.lire(), lectureEtat]).then(([r, etat]) => {
      const reprise = repriseDuNumeroFourni(choixInitial, r, { destination: etat?.destination, repli: varianteGardee(tenantId) });
      if (reprise && fraiche(depart)) {
        dernierRecuLe.current = r.codeRecuLe;
        setNumero(reprise.numero); setCode(reprise.code);
        setChoix(reprise.choix);
      }
    }).catch(() => {});
    // L'abonnement, même quand un numéro est déjà là : le portail et le texte après « Abandonner » en dépendent.
    void lectureEtat.then((etat) => {
      if (etat === null || !fraiche(depart)) return;
      setAbonnement(etat.abonnement); setInclus(etat.inclusDansLePro === true); setEssaiPro(etat.essaiPro === true); setDevise(etat.devise ?? 'eur');
      // Le retour de Stripe, le numéro pas encore attribué : la voie payée est celle que le serveur a retenue.
      if (choixInitial === null && new URLSearchParams(window.location.search).get('abonnement') === 'recu') {
        setChoix((c) => (c === 'fourni' || c === 'fourni_application' ? varianteDuNumeroFourni(etat.destination, c) : c));
      }
    });
    // `api` change d'identité à chaque rendu de la page : l'espace suffit à dire qu'il faut relire.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  /**
   * La fenêtre de Meta rouverte, l'encadré repart à zéro (essai 263, Julien, 2026-11-16 : le « vieux code » restait
   * affiché, « ça porte à confusion »). On retient le code lu à l'ouverture, par sa date de réception chez nous, et on
   * ne montre ensuite qu'un code reçu DEPUIS : une date du serveur comparée à elle-même, jamais à l'horloge du poste.
   */
  const dernierRecuLe = useRef<string | null>(null);
  const codeAvantOuverture = useRef<string | null>(null);
  // Le code affiché avant l'ouverture n'est plus le bon : le prochain qui arrive le remplace. Aussi avant « Reprendre ».
  const oublierCode = () => {
    codeAvantOuverture.current = dernierRecuLe.current;
    setCode(null);
  };
  const ouvrir = () => {
    oublierCode();
    void connexion.connect(ligne ? { parLaLigne: true } : {});
  };

  // Le code se lit en boucle tant qu'un numéro fourni attend sa connexion.
  useEffect(() => {
    if (!fourni || numero === null || connecte) return undefined;
    const minuterie = setInterval(() => {
      const depart = generation.current;
      api.lire().then((r) => {
        if (!fraiche(depart)) return;
        dernierRecuLe.current = r.codeRecuLe;
        setCode(r.codeRecuLe !== null && r.codeRecuLe === codeAvantOuverture.current ? null : r.code);
        setAppelApplication(r.appelApplication === true);
      }).catch(() => {});
    }, INTERVALLE_CODE_MS);
    return () => clearInterval(minuterie);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choix, numero, connecte, tenantId]);

  const geste = async (f: () => Promise<void>) => {
    generation.current += 1;
    enGeste.current = true;
    setEnCours(true);
    setErreur(null);
    try { await f(); } catch (err) { setErreur(err instanceof Error ? err.message : t('Une erreur est survenue', 'Something went wrong')); }
    finally { generation.current += 1; enGeste.current = false; setEnCours(false); }
  };
  const abonne = abonnement !== undefined && abonnement !== null && abonnement.statut !== 'resilie';
  const obtenir = () => geste(async () => { setNumero((await api.obtenir()).numero); setCode(null); setRendu(false); });
  const remplacer = () => geste(async () => { setNumero(null); setCode(null); setNumero((await api.remplacer()).numero); });
  const abandonner = () => geste(async () => {
    const r = await api.abandonner();
    setNumero(null); setCode(null); setChoix(choixInitial); setRendu(true); setFinProgrammee(r.finProgrammee === true);
  });
  const payer = () => geste(async () => { window.location.assign((await api.payer(retour)).url); });
  // Le portail se gère depuis la console ; sur la page du lien, c'est Claude qui résilie.
  const portail = api.portail !== undefined && abonnement !== undefined && abonnement !== null
    ? <BoutonPortail api={api} />
    : null;
  const copier = async () => {
    if (!numero) return;
    try { await navigator.clipboard.writeText(numero); setCopie(true); } catch { setCopie(false); }
  };

  // Par la ligne (lot 3v), la fenêtre attend la solution du partenaire : sans elle, rien ne s'ouvre par la carte chez Meta.
  const pret = connexion.cfg?.enabled === true && (!ligne || (connexion.cfg.solutionId ?? null) !== null);
  const boutonFenetre = (
    <>
      {finiChezMeta && <FiniChezMeta connexion={connexion} aFaire={COEXISTENCE_BOUTON} />}
      <BoutonFenetreMeta connexion={connexion} pret={pret} onClick={ouvrir} testid="ouvrir-fenetre-meta" aFaire={COEXISTENCE_BOUTON} />
      <AideSousLeBouton numero={connexion.cfg?.numeroAide} />
    </>
  );
  // Le numéro fourni par la fenêtre de Meta, en vidéo (lot 6 de l'aide à la connexion) : pas pour l'application, ni pour
  // la ligne, dont la fenêtre n'est pas celle que montre le film.
  const lienVideo = !dansApplication && !ligne ? (
    <a data-testid="video-numero-fourni" href={t(AIDE_NUMERO_FOURNI.fr, AIDE_NUMERO_FOURNI.en)} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-xs font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700">
      {t('Voir la vidéo (3 min)', 'Watch the video (3 min)')}
    </a>
  ) : null;
  // Plus de « Retour » (suivi du lot 1, 2026-12-17) : dans la console, les questions restent au-dessus de l'issue, une
  // autre réponse la change ; le lien de Claude Code arrive avec son choix, sans retour vers un choix qu'il n'a pas proposé.
  // En coexistence, le numéro RESTE dans l'application : la 3e condition (un numéro, le nôtre sinon) n'y apprend rien,
  // et le compte Meta Business, sa carte le dit elle-même, la fenêtre de Meta le crée en chemin. Reste ce qu'il est ;
  // le téléphone, qui scanne le code QR, se dit dans les étapes de la fenêtre (`ETAPES_FENETRE_GARDER`).
  // Le numéro fourni mis dans l'application y reste aussi : même chose. Au numéro fourni par la fenêtre de Meta, la
  // condition d'un numéro à soi n'a plus de sens : il vient d'en choisir un, comme Claude le tait (jaune 10 du lot 3a).
  // Par la fenêtre du partenaire (lot 3v), ni carte ni moyen de paiement : les mêmes conditions sans eux.
  // « J’utilise un numéro existant » par la ligne (lot 3v-2b, comme la carte de `QuiRegleMeta`) : son numéro et le téléphone qui le porte.
  const prerequis = ligne ? (choix === 'apporte' ? [...PREREQUIS_LIGNE, NUMERO_LIGNE_MIEN] : PREREQUIS_LIGNE)
    : choix === 'coexistence' || choix === 'fourni_application' ? PREREQUIS_META.slice(0, 1)
      : choix === 'fourni' ? PREREQUIS_META.slice(0, 2) : PREREQUIS_META;
  /** Ouvre la fenêtre qui garde l'application, avec la reprise des conversations si la personne vient de la demander. */
  const garderLApplication = () => { void connexion.connect({ coexistence: true, historique: historique !== null && reprise === 'oui' }); };
  const aFaireCoexistence = reprendreEnTete ? REPRENDRE_CONNEXION : redirection ? REDIRECTION_BOUTON : COEXISTENCE_BOUTON;
  const boutonCoexistence = (taille: TailleBouton = 'normale') => (
    <>
      {finiChezMeta && <FiniChezMeta connexion={connexion} aFaire={aFaireCoexistence} />}
      <BoutonFenetreMeta connexion={connexion} pret={pret} taille={taille} testid="ouvrir-fenetre-coexistence" aFaire={aFaireCoexistence}
        onClick={garderLApplication} />
      <AideSousLeBouton numero={connexion.cfg?.numeroAide} />
    </>
  );
  /**
   * La carte qui garde l'application WhatsApp Business : ouverte par un lien de Claude, par « Vous pouvez le garder », ou
   * sous la question de l'application. `ordinaire` : le numéro peut servir dans WhatsApp, l'application ordinaire (lot
   * 3a) ; la carte dit qu'il passe dans WhatsApp Business, à installer sur le même téléphone (ses deux magasins). Sans
   * objet quand on vient de répondre que le numéro est déjà dans WhatsApp Business.
   */
  /** Les deux magasins de WhatsApp Business : sous WhatsApp ordinaire, sous « l'installer d'abord », dans sa bulle. */
  const magasins = (
    <span className="mt-3 flex flex-wrap gap-2">
      {MAGASINS_APPLICATION.map((m) => (
        <a key={m.href} href={m.href} target="_blank" rel="noopener noreferrer" className={classesBouton('secondaire', 'petite')}>
          <Icone nom={m.icone} taille="petite" />
          {t(m.libelle.fr, m.libelle.en)}
        </a>
      ))}
    </span>
  );
  // La page du lien de Claude efface son jeton de l'adresse : l'y copier mènerait l'ordinateur à « lien expiré » (relecture du lot D).
  const surLeLienDeClaude = retour === 'brancher';
  /**
   * Deux lignes et un gros bouton (Julien, 2026-12-17 : « c'est quoi ce blabla indigeste ») : sans compte Meta Business,
   * qu'il se crée en chemin ; dans tous les cas, où saisir son numéro. Les phrases sur ce que l'application garde et perd,
   * Claude les dit (`COEXISTENCE_PHRASES`) ; les écrans de Meta, illustrés, viennent au lot 3.
   */
  const sansCompte = compte === 'non' || compte === 'nsp';
  const conseil = (aPortee: boolean) => <ConseilOrdinateur surLeLienDeClaude={surLeLienDeClaude} ia={ia} compteMeta={compte ?? 'nsp'} aPortee={aPortee} />;
  const historiqueAAccepter = historique !== null && reprise === 'oui'
    && <p data-testid="historique-a-accepter" className="mt-2 text-sm font-semibold text-ink-900">{t(HISTORIQUE_A_ACCEPTER.fr, HISTORIQUE_A_ACCEPTER.en)}</p>;
  const carteCoexistence = (ordinaire: boolean, aPortee = true) => (
    <>
    {historique !== null && (
      <div ref={questionReprise} className="mt-6">
        <Question
          testid={TESTID_TUNNEL.question('historique')}
          texte={QUESTION_HISTORIQUE.texte}
          precision={precisionHistorique(historique)}
          choisie={reprise}
          reponses={(['oui', 'non'] as const).map((r) => ({ cle: r, libelle: QUESTION_HISTORIQUE[r], choisir: () => { setRepriseEnTete(false); garderTunnel(tenantId, { historique: r }); setReprise(r); } }))}
        />
      </div>
    )}
    {(historique === null || reprise !== null) && !reprendreEnTete && (
    <div ref={carteOuverte} data-testid="choix-coexistence-ouvert" className="mt-6 rounded-carte border border-ink-200 bg-white p-5">
      {ordinaire && (
        <div data-testid="whatsapp-ordinaire" className="mb-4">
          <p className="text-sm text-ink-700">{t(WHATSAPP_ORDINAIRE.fr, WHATSAPP_ORDINAIRE.en)}</p>
          {magasins}
        </div>
      )}
      {/* Sur un téléphone, le conseil de l'ordinateur (lot D du 2026-12-17) : il ne retire pas le bouton. */}
      {conseil(aPortee)}
      {sansCompte && <p data-testid="coexistence-sans-compte" className="text-sm text-ink-700">{t(GARDER_APPLICATION_COURT.sansCompte.fr, GARDER_APPLICATION_COURT.sansCompte.en)}</p>}
      <p data-testid="coexistence-numero" className="mt-2 text-sm font-medium text-ink-900 first:mt-0">{t(GARDER_APPLICATION_COURT.numero.fr, GARDER_APPLICATION_COURT.numero.en)}</p>
      {historiqueAAccepter}
      <div className="mt-4">{boutonCoexistence('grande')}</div>
    </div>
    )}
    </>
  );
  /**
   * Un numéro de chez nous : relié par la fenêtre de Meta (`choisirFourni`), ou mis DANS l'application puis gardée
   * (`choisirFourniApplication`, lot 3 du 2026-11-17). Dans la console, sa tête en haut de sa carte, sous les questions
   * (suivi du lot 1 : plus de carte qui redemande « Fournissez-moi un numéro »). `gardeLApplication` : comme chaque voie
   * qui garde l'application, elle dit qu'on y paie Meta avec sa carte (`NOTE_CARTE_APPLICATION`).
   */
  const prix = prixDuNumero({ inclusDansLePro: inclus, essaiPro });
  const numeroParMois = prixEn(TARIFS_HT[devise].numero.mois, devise);
  const prixNumero = PRIX_NUMERO_FOURNI.free(numeroParMois);
  const essaiPaiement = essaiProPaiement(numeroParMois);
  const enTeteNumeroDeChezNous = (gardeLApplication: boolean) => {
    const issue = gardeLApplication ? ISSUE_FOURNI_APPLICATION : ISSUE_FOURNI;
    return (
      <div data-testid={gardeLApplication ? 'issue-fourni-application' : 'issue-fourni'} className="mb-3">
        <div className="text-base font-semibold text-ink-900">{t(issue.titre.fr, issue.titre.en)}</div>
        <p className="mt-2 text-sm text-ink-700">{t(issue.texte.fr, issue.texte.en)}</p>
        {/* Son prix en Free (Julien, 2026-11-17, lot 5) ; inclus ou en essai du Pro, la carte le dit déjà dessous. */}
        {prix === 'payant' && <p data-testid="prix-numero-fourni" className="mt-2 text-sm text-ink-700">{t(prixNumero.fr, prixNumero.en)}</p>}
        {'suite' in issue && <p className="mt-2 text-sm text-ink-700">{t(issue.suite.fr, issue.suite.en)}</p>}
        {gardeLApplication && <p data-testid="note-carte-application" className="mt-2 text-sm text-ink-700">{t(NOTE_CARTE_APPLICATION.fr, NOTE_CARTE_APPLICATION.en)}</p>}
      </div>
    );
  };
  /**
   * « Comment voulez-vous utiliser WhatsApp ? » et sa suite (Julien, 2026-11-17, lot 4). `sans` : sans l'application,
   * qu'on installe d'abord si on la choisit ; `second` : un 2e compte dans l'application, pour un autre numéro que le sien.
   * Les deux mènent à « Souhaitez-vous qu'on vous fournisse un numéro ? » (l'API aussi depuis le 2026-12-17) ; sa
   * réponse ouvre sa suite sous les questions (`repondreA`), sauf un numéro à soi dans l'application, qui se garde ici.
   */
  const suiteDeploiement = (variante: VarianteDeploiementNumero) => (
    <>
      <QuestionDeploiement
        variante={variante}
        choisie={deploiement}
        choisir={(r) => repondreA({ question: 'deploiement', reponse: r })}
      />
      {deploiement === 'application' && variante === 'sans' && (
        <div data-testid="note-installer-application" className="text-sm text-ink-700">
          <p>{t(NOTE_INSTALLER_APPLICATION.fr, NOTE_INSTALLER_APPLICATION.en)}</p>
          {magasins}
        </div>
      )}
      {deploiement === 'application' && !sansNumeroFourni && (
        <Question
          testid={TESTID_TUNNEL.question('fournir')}
          texte={QUESTION_FOURNIR.texte}
          precision={QUESTION_FOURNIR.precision}
          choisie={fournir}
          reponses={(['oui', 'non'] as const).map((r) => ({ cle: r, libelle: QUESTION_FOURNIR[r], choisir: () => repondreA({ question: 'fournir', reponse: r }) }))}
        />
      )}
      {deploiement === 'application' && fournir === 'non' && (
        <div data-testid="issue-installer">
          {/* Un avertissement d'une ligne (Julien, 2026-12-17 : « met un point d'exclamation, et puis c'est tout »). */}
          <p data-testid="avertissement-installer" className="mt-6 flex items-start gap-3 rounded-carte border border-alerte-300 bg-alerte-50 p-4 text-sm font-semibold text-ink-900">
            <Icone nom="attention" className="mt-0.5 shrink-0 text-alerte-700" />
            <span>{t(ISSUE_INSTALLER.texte.fr, ISSUE_INSTALLER.texte.en)}</span>
          </p>
          {carteCoexistence(false, false)}
        </div>
      )}
      {deploiement === 'api' && !sansNumeroFourni && (
        <Question
          testid={TESTID_TUNNEL.question('numero')}
          texte={QUESTION_NUMERO.texte}
          precision={QUESTION_NUMERO.precision}
          choisie={numeroPerso}
          reponses={(['oui', 'non'] as const).map((r) => ({ cle: r, libelle: QUESTION_NUMERO[r], choisir: () => repondreA({ question: 'numero', reponse: r }) }))}
        />
      )}
      {deploiement === 'api' && numeroPerso === 'non' && (
        <Question
          testid={TESTID_TUNNEL.question('sert')}
          texte={QUESTION_SERT.texte}
          precision={QUESTION_SERT.precision}
          choisie={sert}
          reponses={(['libre', 'business', 'whatsapp'] as const).map((r) => ({ cle: r, libelle: QUESTION_SERT[r], choisir: () => repondreA({ question: 'sert', reponse: r }) }))}
        />
      )}
    </>
  );

  const messageErreur = (erreur ?? connexion.error)
    && <p data-testid="erreur-connexion" className="mt-4 rounded-controle bg-danger-50 px-3 py-2 text-xs text-danger-700">{erreur ?? connexion.error}</p>;

  return (
    <>
      {reprendreEnTete && (
        <div data-testid="reprise-en-tete" className="mt-6">
          {boutonCoexistence('grande')}
          {messageErreur}
          <div className="mt-6">{conseil(true)}</div>
          {historiqueAAccepter}
        </div>
      )}
      {/* Le navigateur neuf d'une personne qui revient : ses réponses n'y sont pas, donc aucun bouton non plus. */}
      {finiChezMeta && !application && (issue === null || attendReprise) && <div className="mt-6"><FiniChezMeta connexion={connexion} /></div>}
      {/* Ce qu'il faut chez Meta, avant toute fenêtre de Meta : la même source que Claude (guide « compte Meta »). La filière
          application n'a pas de fenêtre de Meta. Le tunnel de la console (`choixInitial` nul) ne l'a pas : ses questions
          disent la même chose une à une, et un pavé au-dessus brouillait le parcours (Julien, 2026-11-17). */}
      {!application && !conditionsEnLecture && choixInitial !== null && !reprendreEnTete && <EncadreChezMeta prerequis={prerequis} />}
      {/* Le lien de Claude ouvre la connexion sans carte d'elle-même (lot 3v-2b) : la page le dit, la console le dit déjà. */}
      {ligne && parLaLigne === 'si-ouverte' && (
        <p data-testid="connexion-sans-carte" className="mt-3 text-sm text-ink-700">
          {t(CONNEXION_SANS_CARTE.fr, CONNEXION_SANS_CARTE.en)}
        </p>
      )}
      {/* Sans réponse gardée, une issue reprise (le retour de Stripe, un numéro déjà attribué) s'affiche seule : un arbre
          vide au-dessus d'un numéro payé redemanderait ce qui est fait. */}
      {choixInitial === null && (choix === null || compte !== null) && (
        // Les questions du tunnel de la vitrine : la page de la console, et la page du lien quand il ne porte pas de mode
        // (donc jamais sur la filière application). Comme sur la vitrine (Julien, 2026-10-30 : « on garde
        // le carré sélectionné et on passe à la question suivante plus bas »), une question répondue reste affichée, sa
        // réponse en évidence, et une autre réponse change la suite. Elles restent aussi quand une issue s'ouvre, dessous
        // (Julien, 2026-12-17 : « on ne voit plus l'historique des choix précédents »).
        <>
        {fenetreCompte && <FenetreCompteMeta onClose={() => setFenetreCompte(false)} />}
        <div ref={arbre} className="mt-6 space-y-3">
          <Question
            testid={TESTID_TUNNEL.question('compte')}
            texte={QUESTION_COMPTE.texte}
            precision={QUESTION_COMPTE.precision}
            choisie={compte}
            reponses={(['oui', 'non', 'nsp'] as const).map((r) => ({ cle: r, libelle: QUESTION_COMPTE[r], choisir: () => repondreA({ question: 'compte', reponse: r }) }))}
            aCote={(
              // À côté des réponses (Julien, 2026-12-17) : ce qu'est un compte Meta Business, dans sa fenêtre (lot 2).
              <button type="button" data-testid="compte-meta-quoi" onClick={() => setFenetreCompte(true)} className="ms-1 text-sm font-semibold text-ink-900 underline">
                {t('Qu’est-ce qu’un compte Meta Business ?', 'What is a Meta Business account?')}
              </button>
            )}
          />
          {compte === 'non' && <p data-testid="note-compte" className="text-sm text-ink-700">{t(QUESTION_COMPTE.noteNon.fr, QUESTION_COMPTE.noteNon.en)}</p>}
          {compte === 'nsp' && (
            <p data-testid="note-compte" className="text-sm text-ink-700">
              {t(QUESTION_COMPTE.noteNsp.avant.fr, QUESTION_COMPTE.noteNsp.avant.en)}
              <a href={META_BUSINESS_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink-900 underline">business.facebook.com</a>
              {t(QUESTION_COMPTE.noteNsp.apres.fr, QUESTION_COMPTE.noteNsp.apres.en)}
            </p>
          )}
          {compte !== null && (
            <>
              <Question
                testid={TESTID_TUNNEL.question('application')}
                illustration={<IphoneWhatsAppBusiness />}
                texte={QUESTION_APPLICATION.texte}
                precision={QUESTION_APPLICATION.precision}
                choisie={appli}
                reponses={(['oui', 'non'] as const).map((r) => ({ cle: r, libelle: QUESTION_APPLICATION[r], choisir: () => repondreA({ question: 'application', reponse: r }) }))}
                bulle={{
                  terme: BULLE_WHATSAPP_BUSINESS.terme,
                  testid: 'bulle-whatsapp-business',
                  contenu: (
                    <>
                      <span className="flex items-start gap-3">
                        {/* eslint-disable-next-line @next/next/no-img-element -- un logo de 8 Ko, sans optimisation à attendre */}
                        <img src={LOGO_WHATSAPP_BUSINESS} alt="" width={40} height={40} className="shrink-0" />
                        <span>{t(BULLE_WHATSAPP_BUSINESS.texte.fr, BULLE_WHATSAPP_BUSINESS.texte.en)}</span>
                      </span>
                      {magasins}
                    </>
                  ),
                }}
              />
              {/* La suite s'affiche dessous, les questions restent : on change de réponse en en cliquant une autre. Avec
                  l'application, qui y a donc un numéro (Julien, 2026-12-17) : est-ce celui-là (le cas 4) ? Oui, on la
                  garde. Non (lot 4 du 2026-11-17) : comment utiliser WhatsApp, l'application (un 2e compte pour un autre
                  numéro, deux au plus) ou l'API. Sans l'application : la même question, l'application étant à installer. */}
              {appli === 'oui' && (
                <>
                  <QuestionMemeNumero choisie={memeNumero} choisir={(r) => repondreA({ question: 'meme_numero', reponse: r })} />
                  {memeNumero === 'oui' && carteCoexistence(false)}
                  {memeNumero === 'non' && suiteDeploiement('second')}
                </>
              )}
              {appli === 'non' && suiteDeploiement('sans')}
            </>
          )}
        </div>
        </>
      )}
      <div ref={suite}>
      {choix === null ? null : choix === 'coexistence' ? (
        // WhatsApp, l'application ordinaire : WhatsApp Business s'installe d'abord sur le même téléphone. Le lien de Claude
        // ne le sait pas : il le dit toujours.
        carteCoexistence(choixInitial !== null || sert === 'whatsapp')
      ) : choix === 'apporte' && application ? (
        <QrApplication api={api} />
      ) : choix === 'apporte' ? (
        <div data-testid="choix-apporte-ouvert" className="mt-6 rounded-carte border border-ink-200 bg-white p-5">
          <p className="text-sm text-ink-700">{t('Dans la fenêtre de Meta, choisissez votre entreprise, saisissez votre numéro et le code reçu.', 'In the Meta window, pick your business, enter your number and the code you receive.')}</p>
          <div className="mt-4">{boutonFenetre}</div>
        </div>
      ) : numero === null ? (
        <div data-testid="choix-fourni-ouvert" className="mt-6 rounded-carte border border-ink-200 bg-white p-5">
          {/* Dans la console, ce qu'est ce numéro, dit une fois (suivi du lot 1) ; le lien de Claude, en une phrase. */}
          {choixInitial === null ? enTeteNumeroDeChezNous(dansApplication) : (
            <p className="text-sm text-ink-700">
              {dansApplication
                ? t('Nous vous attribuons un numéro britannique dédié, que vous ajouterez dans l’application WhatsApp Business.', 'We assign you a dedicated UK number, which you then add in the WhatsApp Business app.')
                : t('Nous vous attribuons un numéro britannique dédié, que vous connecterez dans la fenêtre de Meta.', 'We assign you a dedicated UK number, which you then connect in the Meta window.')}
            </p>
          )}
          {lienVideo}
          {abonne && rendu ? (
            // Rendu par « Abandonner », mais l'abonnement court toujours : on le dit, avec ce qu'on peut en faire.
            <p data-testid="numero-rendu" className="mt-3 text-sm text-ink-700">
              {finProgrammee
                ? t('Numéro rendu. Votre abonnement prend fin à la fin de la période payée : rien ne vous sera plus prélevé.', 'Number given back. Your subscription ends at the end of the paid period: nothing more will be charged.')
                : api.portail
                ? t('Numéro rendu. Votre abonnement continue : obtenez un autre numéro ci-dessous, ou résiliez-le avec « Gérer mon abonnement ».', 'Number given back. Your subscription continues: get another number below, or cancel it with “Manage my subscription”.')
                : ia
                ? t('Numéro rendu. Votre abonnement continue : obtenez un autre numéro ci-dessous, ou demandez à {ia} de le résilier.', 'Number given back. Your subscription continues: get another number below, or ask {ia} to cancel it.').replace('{ia}', ia)
                : t('Numéro rendu. Votre abonnement continue : obtenez un autre numéro ci-dessous, ou demandez à votre IA de le résilier.', 'Number given back. Your subscription continues: get another number below, or ask your AI to cancel it.')}
            </p>
          ) : abonne ? (
            // Payé, mais sans numéro : la réserve était vide au moment du paiement. Le bouton réessaie l'attribution.
            <p data-testid="numero-en-preparation" className="mt-3 text-sm text-ink-700">
              {t('Paiement reçu : votre numéro est en préparation, il s’affichera ici dès qu’il sera prêt.', 'Payment received: your number is being prepared and will show here as soon as it is ready.')}
            </p>
          ) : inclus ? (
            // Un Pro vivant inclut le numéro (lot 6, B2b) : rien à payer.
            <p data-testid="numero-inclus" className="mt-3 text-sm text-ink-700">
              {t('Inclus dans votre offre : rien à payer.', 'Included in your plan: nothing to pay.')}
            </p>
          ) : essaiPro && !(paiementRecu && abonnement === null) ? (
            // Pendant l'essai du Pro (lot 2 du 2026-11-17) : le numéro se paie, et se déduit du premier mois.
            <p data-testid="numero-essai-deduit" className="mt-3 text-sm text-ink-700">
              {t(essaiPaiement.fr, essaiPaiement.en)}
            </p>
          ) : paiementRecu && abonnement === null ? (
            <p data-testid="paiement-en-confirmation" className="mt-3 text-sm text-ink-700">
              {t('Paiement en cours de confirmation… votre numéro s’affichera ici dans quelques secondes.', 'Payment being confirmed… your number will show here in a few seconds.')}
            </p>
          ) : null}
          <div className="mt-4 flex items-center gap-3">
            {abonnement === undefined || abonne || inclus ? (
              <Bouton type="button" enCours={enCours} disabled={enCours} onClick={() => { void obtenir(); }} data-testid="obtenir-numero">
                {t('Obtenir mon numéro', 'Get my number')}
              </Bouton>
            ) : paiementRecu && abonnement === null ? null : (
              // Sans abonnement, ou résilié : même revenu de Stripe, un abonnement résilié se repaie.
              <Bouton type="button" enCours={enCours} disabled={enCours} onClick={() => { void payer(); }} data-testid="payer-numero">
                {t(`Payer ${numeroParMois} HT par mois`, `Pay ${numeroParMois} excl. VAT per month`)}
              </Bouton>
            )}
            {portail}
          </div>
          {/* Les étapes à venir, grisées (Julien, 2026-11-17, lot 4) : après le paiement, le numéro et son code, puis la
              fenêtre de Meta. La première, en cours : obtenir le numéro quand il n'y a rien à payer. Au retour de Stripe,
              le paiement est fait et le numéro arrive : la deuxième passe en cours. */}
          <ol data-testid="etapes-a-venir" className="mt-4 list-decimal space-y-1 ps-5 text-sm">
            <li className={paiementRecu ? 'text-ink-500 line-through' : 'font-semibold text-ink-900'} aria-current={paiementRecu ? undefined : 'step'}>
              {abonnement === undefined || abonne || inclus ? t(ETAPES_A_VENIR.obtenir.fr, ETAPES_A_VENIR.obtenir.en) : t(ETAPES_A_VENIR.payer.fr, ETAPES_A_VENIR.payer.en)}
            </li>
            {(dansApplication ? ETAPES_A_VENIR.application : ETAPES_A_VENIR.api).map((e, i) => (
              <li key={e.fr} className={paiementRecu && i === 0 ? 'font-semibold text-ink-900' : 'text-ink-400'} aria-current={paiementRecu && i === 0 ? 'step' : undefined}>
                {t(e.fr, e.en)}
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          <div className="rounded-carte border border-ink-200 bg-white p-5">
            <div className="text-xs font-medium text-ink-500">{t('Votre numéro', 'Your number')}</div>
            <div className="mt-1 flex items-center gap-3">
              <span data-testid="numero-fourni" className="font-mono text-2xl font-semibold text-ink-900">{numero}</span>
              <Bouton type="button" variante="secondaire" taille="petite" onClick={() => { void copier(); }}>{copie ? t('Copié', 'Copied') : t('Copier', 'Copy')}</Bouton>
            </div>
            {/* Le code arrive ICI, juste sous le numéro, en grand et en couleur (essai 263, Julien, 2026-11-16 : « on voit pas
                bien où ça va apparaître ») ; un point qui pulse pendant l'attente, que la page dit gardée ouverte. */}
            <div data-testid="code-capte" className="mt-4 rounded-carte border-2 border-brand-500 bg-brand-50 p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-brand-600">{t(CODE_ICI.fr, CODE_ICI.en)}</div>
              {code ? (
                <div className="mt-1 font-mono text-4xl font-semibold tracking-widest text-ink-900">{code}</div>
              ) : appelApplication && !dansApplication ? (
                // Le numéro a été tapé dans une application WhatsApp (vécu le 2026-11-17) : son code n'est pas transmis.
                <p data-testid="appel-application" className="mt-2 text-sm font-medium text-ink-900">
                  {t(APPEL_APPLICATION.fr, APPEL_APPLICATION.en)}
                </p>
              ) : (
                <p className="mt-2 flex items-center gap-2 text-sm font-medium text-ink-900">
                  <span aria-hidden className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-brand-500 motion-reduce:animate-none" />
                  {dansApplication ? t('En attente du code de WhatsApp…', 'Waiting for WhatsApp’s code…') : t('En attente du code de Meta…', 'Waiting for Meta’s code…')}
                  <span className="font-normal text-ink-500">{t('(gardez cette page ouverte)', '(keep this page open)')}</span>
                </p>
              )}
            </div>
            {/* Les mêmes étapes que celles que Claude redit (`src/mcp/outils-numero.ts`) : une seule source. */}
            <ol data-testid="etapes-numero-fourni" className="mt-4 list-decimal space-y-1 ps-5 text-sm text-ink-700">
              {(dansApplication ? ETAPES_COMPTE_FOURNI : ETAPES_NUMERO_FOURNI).map((e) => (
                // L'étape de l'appel (`insiste`), en gras : celle où tout se joue (lot 2c).
                <li key={e.fr} className={'insiste' in e && e.insiste ? 'font-semibold text-ink-900' : undefined} data-insiste={'insiste' in e && e.insiste ? '' : undefined}>
                  {t(e.fr, e.en)}
                </li>
              ))}
            </ol>
            {!dansApplication && (
              <p data-testid="si-seul-text-message" className="mt-2 ps-5 text-xs text-ink-500">{t(SI_SEUL_TEXT_MESSAGE.fr, SI_SEUL_TEXT_MESSAGE.en)}</p>
            )}
            {lienVideo && <div className="ps-5">{lienVideo}</div>}
            <div className="mt-4">
              {/* Mis dans l'application (plan 2026-10-31) : une fois le compte créé, la même fenêtre qu'en coexistence. */}
              {!dansApplication ? boutonFenetre : !application ? boutonCoexistence() : !qrDemande ? (
                <Bouton type="button" onClick={() => setQrDemande(true)} data-testid="afficher-qr-application">
                  {t('J’ai créé le compte : afficher le QR code', 'I created the account: show the QR code')}
                </Bouton>
              ) : null}
            </div>
          </div>
          {application && qrDemande && <QrApplication api={api} />}
          {/* Ce que l'application garde et perd (Julien, 2026-10-31) : la reprise d'un numéro fourni mis dans l'application. */}
          {choix === 'fourni_application' && (
            <div data-testid="suite-fourni-application" className="rounded-carte border border-ink-200 bg-white p-5">
              {[SUITE_FOURNI_APPLICATION, ...COEXISTENCE_PHRASES].map((p) => <p key={p.fr} className="mt-2 text-sm text-ink-700 first:mt-0">{t(p.fr, p.en)}</p>)}
              {/* L'application gardée, Meta se paie avec sa carte (lot 3 du 2026-11-17), comme sur chaque voie qui la garde. */}
              <p data-testid="note-carte-application" className="mt-2 text-sm text-ink-700">{t(NOTE_CARTE_APPLICATION.fr, NOTE_CARTE_APPLICATION.en)}</p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <Bouton type="button" variante="discret" taille="petite" disabled={enCours} onClick={() => { void remplacer(); }} data-testid="remplacer-numero">
              {/* Mis dans l'application, le numéro n'a plus besoin de ce bouton que pour le code de l'application qui n'arrive
                  pas, avant d'y avoir créé le compte. */}
              {choix === 'fourni_application'
                ? t('Le code n’arrive pas ? En obtenir un autre', 'The code does not arrive? Get another one')
                : application
                ? t('Ce numéro ne passe pas ? En obtenir un autre', 'This number does not go through? Get another one')
                : t('Meta refuse ce numéro ? En obtenir un autre', 'Meta refuses this number? Get another one')}
            </Bouton>
            <Bouton type="button" variante="discret" taille="petite" disabled={enCours} onClick={() => { void abandonner(); }} data-testid="abandonner-numero">
              {t('Abandonner', 'Give up')}
            </Bouton>
            {portail}
          </div>
        </div>
      )}
      </div>
      {connexion.peutEtreBloquee && <p data-testid="fenetre-bloquee" className="mt-4 text-xs text-ink-500">{t(FENETRE_BLOQUEE.fr, FENETRE_BLOQUEE.en)}</p>}
      {!reprendreEnTete && messageErreur}
      <ValidationConnexion visible={connexion.validation} />
      {/* #3441072 : le numéro sert dans l'application ; la sortie rouvre la fenêtre en la gardant (lot D du 2026-12-17). La
          ligne de crédit exclut l'application : pas de bouton par elle. Pas de bouton non plus tant que la question de la reprise
          attend sa réponse, au-dessus : il ouvrirait la fenêtre sans elle. */}
      <AideErreurMeta code={connexion.erreurMeta} garder={ligne || choix === 'fourni' || attendReprise ? undefined : () => {
        setRepriseEnTete(false);
        // La question de la reprise d'abord, si elle se pose : Meta ne la permet qu'à cette connexion.
        if (choix === 'apporte' && connexion.cfg?.historique) setChoix('coexistence'); else garderLApplication();
      }} />
      <ContactPerdu connexion={connexion} avantDeReprendre={oublierCode} />
      {casMeta && !connecte && (panneauMeta ? (
        <ModeOperatoire cas={casMeta} fenetreOuverte={connexion.busy && !redirection} toujoursLa={connexion.toujoursLa} numero={choix === 'fourni' ? numero : null} code={choix === 'fourni' ? code : null}
          onMasquer={() => setPanneauMeta(false)} onEcrire={ecrireAuSupport ? () => setEcrire(true) : undefined} numeroAide={connexion.cfg?.numeroAide} />
      ) : (
        <p className="mt-4 text-sm">
          <button type="button" onClick={() => setPanneauMeta(true)} data-testid="revoir-etapes-meta" className="font-medium text-brand-600 hover:underline">
            {t('Revoir les étapes de Meta', 'See Meta’s steps again')}
          </button>
        </p>
      ))}
      {/* Lot 4 du tunnel : écrire au support sans quitter la page. La session de la console seule (le lien de Claude a
          `contact_support`), et seulement une fois une issue ouverte : avant, il n'y a que des questions à lire. */}
      {ecrireAuSupport && issue !== null && (
        <p className="mt-6 text-sm text-ink-700">
          {t('Besoin d’aide ? ', 'Need help? ')}
          <button type="button" onClick={() => setEcrire(true)} data-testid="ecrire-au-support" className="font-semibold text-brand-600 hover:underline">
            {t('Écrivez-nous', 'Write to us')}
          </button>
        </p>
      )}
      {ecrireAuSupport && ecrire && (
        <EcrireAuSupport
          envoyer={ecrireAuSupport}
          contexte={() => contexteDeclare({
            reponses: reponsesDeLEtat(questions), choix: issue, filiere, parLaLigne: ligne,
            erreur: erreur ?? connexion.error, erreurMeta: connexion.erreurMeta, contactPerdu: connexion.contactPerdu,
            fenetreBloquee: connexion.peutEtreBloquee, numeroFourni: numero !== null, codeRecu: code !== null,
            langue: locale, navigateur: window.navigator.userAgent, largeur: window.innerWidth, hauteur: window.innerHeight,
            page: window.location.pathname,
          })}
          onClose={() => setEcrire(false)}
        />
      )}
    </>
  );
}

type Texte = { readonly fr: string; readonly en: string };

/** Par la ligne de crédit déjà payée, dit sur la page du lien (la console le dit dans son fil). */
export const CONNEXION_SANS_CARTE: Texte = {
  fr: 'Sans carte chez Meta : vos messages se paieront par votre ligne de crédit.',
  en: 'No card at Meta: your messages will be paid by your credit line.',
};

/** Sous le paiement du numéro pendant l'essai du Pro (lot 2 du 2026-11-17). */
const essaiProPaiement = (prix: string): Texte => ({
  fr: `Pendant votre essai de 14 jours, le numéro se paie ${prix} HT, déduits de votre première facture de formule Pro. Sans formule Pro au bout de l’essai, ces ${prix} ne vous sont pas remboursés, et le numéro reste à ${prix} HT par mois.`,
  en: `During your 14-day trial, the number costs ${prix} excl. VAT, deducted from your first Pro plan invoice. Without the Pro plan at the end of the trial, these ${prix} are not refunded, and the number stays at ${prix} excl. VAT per month.`,
});

/** Dit à la place du code quand l'application WhatsApp a appelé un numéro destiné à la fenêtre de Meta (2026-11-17). */
export const APPEL_APPLICATION: Texte = {
  fr: 'Ce numéro a été saisi dans une application WhatsApp : ce code-là n’est pas transmis. Ce numéro ne se met pas dans '
    + 'l’application : saisissez-le dans la fenêtre de Meta (bouton ci-dessous), en suivant les étapes.',
  en: 'This number was entered in a WhatsApp app: that code is not passed on. This number does not go in the app: enter '
    + 'it in the Meta window (button below), following the steps.',
};

/** Le titre de l'encadré du code, que l'étape « le code s'affiche… » désigne (essai 263). */
export const CODE_ICI: Texte = { fr: 'Le code s’affichera ici', en: 'The code will appear here' };

/**
 * Une bulle d'explication (Julien, 2026-11-17, lot 4) : elle s'ouvre au survol, au focus ou au clic, sans quitter le
 * tunnel, comme les bulles de la vitrine. Un vrai bouton (`aria-expanded`, `aria-controls`) ; Échap ou la sortie de la
 * souris la ferment ; un lien dedans reste cliquable, le focus qui y passe ne la fermant pas. L'écart entre le terme et
 * la bulle est une marge INTÉRIEURE de la bulle : la souris qui le traverse ne sort pas, et atteint les liens.
 * `auDessus` : elle s'ouvre vers le haut, pour ne pas couvrir le bouton placé dessous (les cartes du déploiement).
 */
function Bulle({ declencheur, testid, children, auDessus = false }: { declencheur: ReactNode; testid: string; children: ReactNode; auDessus?: boolean }) {
  const [ouverte, setOuverte] = useState(false);
  const id = useId();
  return (
    <span
      className="relative inline-block"
      onMouseEnter={() => setOuverte(true)}
      onMouseLeave={() => setOuverte(false)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOuverte(false); }}
      onKeyDown={(e) => { if (e.key === 'Escape') setOuverte(false); }}
    >
      <button
        type="button"
        className="font-semibold text-ink-900 underline decoration-dotted underline-offset-2"
        aria-expanded={ouverte}
        aria-controls={id}
        onClick={() => setOuverte(true)}
        onFocus={() => setOuverte(true)}
        data-testid={testid}
      >
        {declencheur}
      </button>
      <span
        id={id}
        hidden={!ouverte}
        data-testid={`${testid}-bulle`}
        className={`absolute start-0 z-20 w-72 max-w-[80vw] ${auDessus ? 'bottom-full pb-2' : 'top-full pt-2'}`}
      >
        <span className="block rounded-carte border border-ink-200 bg-white p-3 text-start text-xs font-normal text-ink-700 shadow-lg">
          {children}
        </span>
      </span>
    </span>
  );
}

/**
 * Les puces qui disent ce que le client voit (son numéro, ou le nom de l'entreprise) : elles ouvrent la fenêtre « Ce que
 * vos clients voient » (lot 2, 2026-12-17), deux téléphones côte à côte.
 */
const PUCES_DU_NOM: readonly string[] = [NOM_AFFICHE.fr, NUMERO_VU.fr];

/**
 * « Comment voulez-vous utiliser WhatsApp ? » (Julien, 2026-11-17, lot 4) : deux cartes à puces depuis le 2026-12-17
 * (`CarteDeChoix`), la réponse sous chaque carte, comme les cartes de la vitrine. `second` : la carte de l'application dit
 * « un 2e compte », deux au plus. La carte de l'application mène à la fiche de l'application gardée.
 */
function QuestionDeploiement({ variante, choisie, choisir }: {
  variante: VarianteDeploiementNumero;
  choisie: 'application' | 'api' | null;
  choisir(r: 'application' | 'api'): void;
}) {
  const t = useT();
  const [nomOuvert, setNomOuvert] = useState(false);
  const cartes = [
    { cle: 'application' as const, carte: variante === 'second' ? DEPLOIEMENT_SECOND : QUESTION_DEPLOIEMENT.application, enSavoirPlus: t(AIDE_GARDER_APPLICATION.fr, AIDE_GARDER_APPLICATION.en) },
    { cle: 'api' as const, carte: QUESTION_DEPLOIEMENT.api, enSavoirPlus: undefined },
  ];
  return (
    <div data-testid={TESTID_TUNNEL.question('deploiement')} data-variante={variante} className="rounded-carte border border-ink-200 bg-white p-5">
      <div className="text-base font-semibold text-ink-900">{t(QUESTION_DEPLOIEMENT.texte.fr, QUESTION_DEPLOIEMENT.texte.en)}</div>
      <p className="mt-1 text-xs text-ink-500">{t(QUESTION_DEPLOIEMENT.precision.fr, QUESTION_DEPLOIEMENT.precision.en)}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {cartes.map((c) => (
          <CarteDeChoix
            key={c.cle}
            carte={c.carte}
            choisie={choisie === null ? null : choisie === c.cle}
            choisir={() => choisir(c.cle)}
            testid={`deploiement-${c.cle}`}
            testidReponse={TESTID_TUNNEL.reponse('deploiement', c.cle)}
            enSavoirPlus={c.enSavoirPlus}
            voirSur={PUCES_DU_NOM}
            surVoir={() => setNomOuvert(true)}
          />
        ))}
      </div>
      {nomOuvert && <FenetreNomAffiche onClose={() => setNomOuvert(false)} />}
    </div>
  );
}

/**
 * « Voulez-vous utiliser ce numéro-là ? » (le cas 4) en deux cartes à puces (Julien, 2026-12-17) : ce qu'on garde et ce
 * qu'on n'a pas avec l'application, puis ce qui vient avec un autre numéro. Les réponses restent « Oui » et « Non ».
 */
function QuestionMemeNumero({ choisie, choisir }: { choisie: 'oui' | 'non' | null; choisir(r: 'oui' | 'non'): void }) {
  const t = useT();
  const [nomOuvert, setNomOuvert] = useState(false);
  return (
    <div data-testid={TESTID_TUNNEL.question('meme-numero')} className="rounded-carte border border-ink-200 bg-white p-5">
      <div className="text-base font-semibold text-ink-900">{t(QUESTION_MEME_NUMERO.texte.fr, QUESTION_MEME_NUMERO.texte.en)}</div>
      <p className="mt-1 text-xs text-ink-500">{t(QUESTION_MEME_NUMERO.precision.fr, QUESTION_MEME_NUMERO.precision.en)}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {(['oui', 'non'] as const).map((r) => (
          <CarteDeChoix
            key={r}
            carte={CARTES_MEME_NUMERO[r]}
            choisie={choisie === null ? null : choisie === r}
            choisir={() => choisir(r)}
            testid={`meme-numero-${r}`}
            testidReponse={TESTID_TUNNEL.reponse('meme-numero', r)}
            enSavoirPlus={r === 'oui' ? t(AIDE_GARDER_APPLICATION.fr, AIDE_GARDER_APPLICATION.en) : undefined}
            voirSur={PUCES_DU_NOM}
            surVoir={() => setNomOuvert(true)}
          />
        ))}
      </div>
      {nomOuvert && <FenetreNomAffiche onClose={() => setNomOuvert(false)} />}
    </div>
  );
}

/**
 * Une question du tunnel, comme sur la vitrine : elle reste affichée une fois répondue, la réponse choisie en évidence
 * (`aria-pressed`) et les autres estompées mais cliquables, pour changer de chemin. `bulle` : un terme du titre qui ouvre
 * une bulle (« WhatsApp Business », lot 4 du 2026-11-17).
 */
export function Question({ testid, texte, precision, choisie, reponses, bulle, aCote, illustration, fige = false }: {
  testid: string;
  texte: Texte;
  precision?: Texte;
  choisie: string | null;
  reponses: ReadonlyArray<{ cle: string; libelle: Texte; choisir(): void }>;
  bulle?: { terme: Texte; testid: string; contenu: ReactNode };
  /** Posé dans la rangée des réponses, après elles : une explication à un clic (le compte Meta Business, 2026-12-17). */
  aCote?: ReactNode;
  /** Un visuel à droite de la question sur l'ordinateur, dessous au téléphone (l'iPhone de WhatsApp Business, lot 2). */
  illustration?: ReactNode;
  /** Une fenêtre de Meta est ouverte : changer de réponse démonterait la connexion en cours. */
  fige?: boolean;
}) {
  const t = useT();
  const titre = t(texte.fr, texte.en);
  const terme = bulle ? t(bulle.terme.fr, bulle.terme.en) : '';
  const rang = bulle ? titre.indexOf(terme) : -1;
  return (
    <div data-testid={testid} className={`rounded-carte border border-ink-200 bg-white p-5 ${illustration ? 'sm:flex sm:items-start sm:justify-between sm:gap-6' : ''}`}>
      <div className="min-w-0 flex-1">
      <div className="text-base font-semibold text-ink-900">
        {bulle && rang >= 0 ? (
          <>
            {titre.slice(0, rang)}
            <Bulle testid={bulle.testid} declencheur={terme}>{bulle.contenu}</Bulle>
            {titre.slice(rang + terme.length)}
          </>
        ) : titre}
      </div>
      {precision && <p className="mt-1 text-xs text-ink-500">{t(precision.fr, precision.en)}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {reponses.map((r) => (
          <Bouton
            key={r.cle}
            type="button"
            variante={choisie === r.cle ? 'principal' : 'choix'}
            className={`min-w-[6rem] ${choisie !== null && choisie !== r.cle ? 'opacity-60 hover:opacity-100' : ''}`}
            aria-pressed={choisie === r.cle}
            disabled={fige}
            onClick={r.choisir}
            data-testid={`${testid}-${r.cle}`}
          >
            {t(r.libelle.fr, r.libelle.en)}
          </Bouton>
        ))}
        {aCote}
      </div>
      </div>
      {illustration && <div className="mt-4 flex justify-center sm:mt-0">{illustration}</div>}
    </div>
  );
}

/**
 * Le portail client de Stripe (jaune 1 de la relecture de la livraison B) : changer de carte, lire les factures,
 * résilier. Rien sans `api.portail`, c'est-à-dire sur la page du lien de Claude Code.
 */
export function BoutonPortail({ api }: { api: ApiConnexionNumero }) {
  const t = useT();
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const ouvrir = api.portail;
  if (!ouvrir) return null;
  const aller = async () => {
    setEnCours(true);
    setErreur(null);
    try { window.location.assign((await ouvrir()).url); } catch (err) {
      setErreur(err instanceof Error ? err.message : t('Une erreur est survenue', 'Something went wrong'));
      setEnCours(false);
    }
  };
  return (
    <>
      <Bouton type="button" variante="discret" taille="petite" enCours={enCours} disabled={enCours} onClick={() => { void aller(); }} data-testid="gerer-abonnement">
        {t('Gérer mon abonnement', 'Manage my subscription')}
      </Bouton>
      {erreur && <span className="text-xs text-danger-700">{erreur}</span>}
    </>
  );
}

/** Le délai entre deux lectures du code pendant que la fenêtre de Meta est ouverte. */
const INTERVALLE_CODE_MS = 3_000;

/**
 * La variante du numéro fourni choisie dans la console, gardée par le navigateur pour CET espace (2026-10-31) : le retour
 * de Stripe, un rechargement, ou un retour plus tard dans un autre onglet reprennent le parcours sans savoir quelle
 * question y a mené. Un REPLI depuis le 2026-12-25 : la destination retenue par le serveur passe avant
 * (`varianteDuNumeroFourni`). Mémoire indisponible et rien de retenu : la fenêtre de Meta.
 */
const cleVariante = (tenantId: string) => `mba.numero-variante.${tenantId}`;
function varianteGardee(tenantId: string): VarianteNumeroFourni {
  try { return window.localStorage.getItem(cleVariante(tenantId)) === 'fourni_application' ? 'fourni_application' : 'fourni'; } catch { return 'fourni'; }
}
function garderVariante(tenantId: string, v: VarianteNumeroFourni): void {
  try { window.localStorage.setItem(cleVariante(tenantId), v); } catch { /* mémoire indisponible : la variante d'avant au retour */ }
}
