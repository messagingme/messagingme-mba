'use client';

import { useEffect, useRef, useState } from 'react';
import type { EsConfig } from '@/lib/api';
import type { ApiConnexionNumero } from '@/lib/api/connexion-numero';
import { ouvrirFenetreMeta, prechargerFbSdk, SdkFacebookIndisponible } from '@/lib/fb-sdk';
import { estTelephone } from '@/lib/conseil-ordinateur';
import { DELAI_FENETRE_BLOQUEE_MS, DELAI_TOUJOURS_LA_MS, optionsFenetreMeta } from '@/lib/fenetre-meta';
import { issueSansCode, lireEcranDeFermetureEs, lireErreurEs, lireFermetureEs, lireMessageEs, retenirMessageEs, type MessageEs } from '@/lib/message-es';
import type { SignalEtape } from './partage/parcours-connexion';
import { useT } from '@/lib/i18n';

/**
 * LA CONNEXION D'UN NUMÉRO (Embedded Signup de Meta), partagée par la zone « Connecter ton compte WhatsApp » de
 * l'Accueil et par l'interrupteur « Numéro WhatsApp » du bloc « Canaux et services ».
 *
 * Sortie telle quelle de `ConnectNumberZone` (2026-09-25) : l'interrupteur rallumé sur un espace sans numéro
 * lance « la connexion actuelle » (plan du 2026-09-25), et la recopier aurait fait deux fenêtres Meta à tenir
 * alignées, dont une qui aurait raté le prochain correctif.
 *
 * DEUX INSTANCES PEUVENT VIVRE SUR UNE PAGE (lot E du Crédit WhatsApp : le guide de la carte chez Meta et le bouton
 * « Connecter mon numéro » du Crédit WhatsApp, resté en second) : chacune écoute les messages de la fenêtre de Meta et en garde
 * les identifiants, mais seule celle dont `connect` a ouvert la fenêtre envoie la fin au serveur, avec ce qu'elle a
 * capturé depuis (remis à zéro à l'ouverture).
 */
export interface ConnexionNumero {
  /** `null` = configuration pas encore lue. `enabled: false` = pas de configuration d'inscription sur l'instance. */
  cfg: EsConfig | null;
  busy: boolean;
  /**
   * La fenêtre est attendue depuis quelques secondes : la page ajoute `FENETRE_BLOQUEE` sous le bouton. Rien ne se
   * réactive : la page ne sait pas distinguer une fenêtre bloquée d'une fenêtre ouverte où le client remplit ses écrans.
   */
  peutEtreBloquee: boolean;
  /** La fenêtre est encore ouverte après `DELAI_TOUJOURS_LA_MS` : le panneau de Meta dit quoi faire, sans attendre sa fin. */
  toujoursLa: boolean;
  error: string | null;
  /**
   * Le code de l'erreur sur laquelle la fenêtre de Meta s'est fermée (`CANCEL` avec `error_id`, essai 263) : la page
   * affiche l'aide de celles que nous savons expliquer (`aideErreurMeta`). `null` : aucune.
   */
  erreurMeta: string | null;
  /**
   * La fenêtre de Meta s'est fermée sur un succès et le serveur finit la connexion (échange du jeton, abonnement,
   * enregistrement du numéro, ligne de crédit) : jusqu'à une demi-minute, que la page dit (essai 263, Julien,
   * 2026-11-16 : « la fenêtre précédente est restée super longtemps »).
   */
  validation: boolean;
  /**
   * La fenêtre a rendu sans code et sans que Meta annonce de fermeture (`issueSansCode`) : elle a pu perdre le contact
   * avec la page et continuer sans elle. La page dit de la terminer puis de reprendre (`ContactPerdu`), au lieu de
   * « annulée » (retour d'un utilisateur de Claude Code, 2026-12-15).
   */
  contactPerdu: boolean;
  /** Le contact n'est pas perdu : l'onglet est parti chez Meta, et la page a été retrouvée avant la fin. L'encadré le dit autrement. */
  pageRetrouvee: boolean;
  /** Rouvre la fenêtre de Meta avec les options de la dernière ouverture (coexistence, fenêtre du partenaire). */
  reprendre(): void;
  /**
   * Ouvre la fenêtre de Meta. `coexistence` : le numéro reste dans l'application WhatsApp Business (plan 2026-10-24,
   * `optionsFenetreMeta`) ; `parLaLigne` : la fenêtre du partenaire (lot E du Crédit WhatsApp), avec l'identifiant de sa
   * solution que la configuration rend à cet espace ; absents, le parcours d'aujourd'hui. `historique` : la personne a
   * demandé la reprise de ses anciennes conversations, que le serveur demande à Meta une fois le numéro relié.
   */
  connect(o?: OptionsConnexion): Promise<void>;
}
interface OptionsConnexion { coexistence?: boolean; parLaLigne?: boolean; historique?: boolean }

/** Attend qu'une valeur apparaisse (session info postMessage), sinon null au timeout. */
function waitFor<T>(get: () => T | undefined, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    const start = Date.now();
    const t = setInterval(() => {
      const v = get();
      if (v !== undefined) { clearInterval(t); resolve(v); }
      else if (Date.now() - start > timeoutMs) { clearInterval(t); resolve(null); }
    }, 200);
  });
}

/**
 * Les options de « Renouveler la connexion Meta » d'un numéro DÉJÀ relié : en coexistence, la fenêtre qui GARDE
 * l'application WhatsApp Business ; sinon la fenêtre ordinaire. La fenêtre ordinaire sur un numéro gardé dans l'application
 * l'en ferait sortir (plan de la coexistence, relecture du lot 1). Un compte lu d'une API plus ancienne (sans le champ) :
 * la fenêtre ordinaire, comme avant.
 */
/** Où en est la fenêtre de Meta, pour le bouton qui l'ouvre (lot 3 du tunnel, spec § 9.1). */
export type EtatDuBouton = 'a_faire' | 'ouverte' | 'validation' | 'a_reprendre';

/**
 * Bleu à faire, orange fenêtre ouverte puis validation, rouge à reprendre (une erreur, un code de Meta, un contact perdu,
 * fenêtre fermée). Rouverte après un échec, elle redevient orange.
 */
export function etatDuBouton(c: Pick<ConnexionNumero, 'busy' | 'validation' | 'error' | 'erreurMeta' | 'contactPerdu'>): EtatDuBouton {
  if (c.busy) return c.validation ? 'validation' : 'ouverte';
  return c.error !== null || c.erreurMeta !== null || c.contactPerdu ? 'a_reprendre' : 'a_faire';
}

export function optionsDeRenouvellement(compte: { coexistence?: boolean } | null | undefined): { coexistence?: boolean } {
  return compte?.coexistence === true ? { coexistence: true } : {};
}

/**
 * Point d'entrée de l'**Embedded Signup Meta** (Tech Provider). Le geste ouvre la popup Meta (SDK FB +
 * config_id) ; la popup renvoie (1) un `code` échangeable (TTL 30 s, via le callback FB.login) et (2) `waba_id` +
 * `phone_number_id` (via postMessage `WA_EMBEDDED_SIGNUP`). On poste les trois au backend qui échange, rattache
 * et abonne. Si META_ES_CONFIG_ID n'est pas posé côté serveur, `cfg.enabled` est faux et rien ne s'ouvre.
 */
export function useConnexionNumero(
  tenantId: string,
  /** L'autorité des appels : la session de la console (`apiDeLaSession`) ou le lien de Claude Code (`apiDuLien`, lot 3c). */
  api: Pick<ApiConnexionNumero, 'config' | 'completer' | 'etat' | 'signalerContactPerdu' | 'signalerEtape' | 'lienRedirection'>,
  onConnected: (avertissements: string[]) => void,
): ConnexionNumero {
  const t = useT();
  const [cfg, setCfg] = useState<EsConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [erreurMeta, setErreurMeta] = useState<string | null>(null);
  const [validation, setValidation] = useState(false);
  // L'erreur annoncée par la fenêtre à sa fermeture : elle arrive par postMessage, avant le callback de FB.login.
  const erreurRef = useRef<string | null>(null);
  // Meta a annoncé la fermeture de sa fenêtre (`CANCEL`) : sans cette annonce, une réponse sans code est un contact perdu.
  const fermetureRef = useRef(false);
  // L'écran où Meta a annoncé la fermeture (`current_step`), pour le journal du parcours.
  const ecranRef = useRef<string | null>(null);
  // « Reprendre la connexion » rouvre la fenêtre : le journal du parcours distingue la reprise de la première ouverture.
  const ouvertureRef = useRef(0);
  // Une fenêtre de Meta est ouverte et n'a encore rien rendu : la page quittée à ce moment le signale (`fenetre_quittee`).
  const fenetreEnCoursRef = useRef(false);
  const [contactPerdu, setContactPerdu] = useState(false);
  const [pageRetrouvee, setPageRetrouvee] = useState(false);
  // Les options de la dernière ouverture, que « Reprendre » rejoue.
  const optionsRef = useRef<OptionsConnexion>({});
  // waba_id / phone_number_id arrivent par postMessage, PAS par le callback FB.login -> stash dans une ref. Le
  // compte peut arriver SEUL : la fenêtre finie sans numéro (lot 3b, `lireMessageEs`).
  const idsRef = useRef<MessageEs | undefined>(undefined);
  // L'objet `api` change d'identité à chaque rendu de l'appelant : on lit toujours le dernier, l'espace décidant seul
  // quand relire la configuration.
  const apiRef = useRef(api);
  apiRef.current = api;
  /** Une étape au journal du parcours (le parcours disséqué) : rien n'en dépend ici, une route absente ou une panne s'avalent. */
  const envoyer = (signal: SignalEtape): Promise<void> => Promise.resolve().then(() => apiRef.current.signalerEtape(signal)).then(() => {}, () => {});
  const signaler = (signal: SignalEtape) => { void envoyer(signal); };
  // La marque d'essai se lit dès l'arrivée : une navigation dans la console peut retirer `?essai=` avant le clic.
  useEffect(() => { secoursParRedirection(); }, []);

  useEffect(() => {
    apiRef.current.config().then(setCfg).catch(() => setCfg({ enabled: false, appId: '', configId: '', graphVersion: '' }));
  }, [tenantId]);

  // Le SDK se charge dès que la fenêtre est possible, pas au clic : `ouvrirFenetreMeta`.
  useEffect(() => {
    if (cfg?.enabled) prechargerFbSdk(cfg.appId, cfg.graphVersion, t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg]);

  const [peutEtreBloquee, setPeutEtreBloquee] = useState(false);
  const [toujoursLa, setToujoursLa] = useState(false);
  useEffect(() => {
    if (!busy) { setPeutEtreBloquee(false); setToujoursLa(false); return undefined; }
    const bloquee = setTimeout(() => setPeutEtreBloquee(true), DELAI_FENETRE_BLOQUEE_MS);
    const longue = setTimeout(() => setToujoursLa(true), DELAI_TOUJOURS_LA_MS);
    return () => { clearTimeout(bloquee); clearTimeout(longue); };
  }, [busy]);

  useEffect(() => {
    // L'origine, le type du message et la lecture des identifiants : `lireMessageEs` (`@/lib/message-es`).
    const FB_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*facebook\.com$/;
    /** Contenu d'un message, en texte, pour la trace de diagnostic. Ne throw jamais (données arbitraires). */
    const brut = (v: unknown): string => {
      if (typeof v === 'string') return v;
      try { return JSON.stringify(v) ?? String(v); } catch { return '[non sérialisable]'; }
    };
    function onMsg(e: MessageEvent) {
      // ⚠️ Trace AVANT les filtres de `lireMessageEs`. Ils rendent `null` en SILENCE (origine, JSON illisible,
      // étiquette inattendue), ce qui rendait impossible de distinguer « Meta n'a rien envoyé » de « Meta a
      // envoyé quelque chose qu'on a jeté ». Cette confusion a coûté un aller-retour de diagnostic sur un
      // embarquement bloqué (2026-08-17) : sans cette trace, on cherche du côté de Meta un défaut qui est chez
      // nous, ou l'inverse. On ne journalise QUE ce qui vient de Facebook ou parle d'Embedded Signup, pour ne
      // pas noyer la console dans les messages des extensions du navigateur.
      const texte = brut(e.data);
      if (FB_ORIGIN.test(e.origin) || texte.includes('WA_EMBEDDED')) {
        // eslint-disable-next-line no-console
        console.info('[ES] message reçu | origine =', e.origin, '| contenu =', texte.slice(0, 400));
      }
      // On capture les identifiants dès qu'ils sont présents, QUEL QUE SOIT l'événement (FINISH, FINISH_ONLY_WABA...),
      // en chaîne OU en nombre (Meta n'est pas constant) -> plus de « popup n'a rien renvoyé » à tort.
      const erreurLue = lireErreurEs(e.origin, e.data);
      if (erreurLue) erreurRef.current = erreurLue.code;
      if (lireFermetureEs(e.origin, e.data)) fermetureRef.current = true;
      const ecran = lireEcranDeFermetureEs(e.origin, e.data);
      if (ecran !== null) ecranRef.current = ecran;
      const lu = lireMessageEs(e.origin, e.data);
      if (!lu) return;
      idsRef.current = retenirMessageEs(idsRef.current, lu);
      // eslint-disable-next-line no-console
      console.info('[ES] identifiants capturés', lu.evenement ?? '', lu.wabaId, lu.phoneNumberId ?? 'sans numéro');
    }
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  // LA PAGE QUITTÉE PENDANT QUE LA FENÊTRE DE META EST OUVERTE (2026-12-17) : sur un téléphone, la fenêtre vit dans un
  // autre onglet et le client revient par une page neuve ; rien ne disait alors qu'une fenêtre avait été abandonnée. Le
  // signal part en `keepalive` (`signalerEtape`), une fois : la fenêtre est ensuite tenue pour close.
  useEffect(() => {
    function auDepart() {
      if (!fenetreEnCoursRef.current) return;
      fenetreEnCoursRef.current = false;
      signaler({ etape: 'fenetre_quittee' });
    }
    window.addEventListener('pagehide', auDepart);
    return () => window.removeEventListener('pagehide', auDepart);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** L'onglet part chez Meta, qui le renvoie sur notre API avec le code : l'application gardée seulement (`connect`). */
  async function partirChezMeta(historique: boolean) {
    optionsRef.current = { coexistence: true, historique };
    setBusy(true);
    setError(null);
    setErreurMeta(null);
    setContactPerdu(false);
    await envoyer({ etape: 'fenetre_ouverte', reprise: ouvertureRef.current > 1, coexistence: true, parLaLigne: false, redirection: true });
    try {
      const { url } = await apiRef.current.lienRedirection({ coexistence: true, historique });
      // 🔴 LA PAGE RETROUVÉE N'EST PAS UN CUL-DE-SAC (2026-12-29). Sur Android, Meta s'ouvre hors de l'onglet : cette page n'est
      // jamais partie, et WhatsApp y renvoie après le code, avant la fin. Le retour en arrière la rend aussi telle quelle
      // (`pageshow`, mémoire du navigateur). Une fois par départ, si rien n'est relié : « Reprendre la connexion », et le serveur
      // prévient l'IA. Un numéro déjà relié (une connexion finie dans l'autre page, ou renouvelée) n'a rien à reprendre ; l'état
      // illisible, si : mieux vaut un bouton de trop. Le bouton, lui, resert sans attendre la lecture.
      const retrouvee = async () => {
        document.removeEventListener('visibilitychange', surVisibilite);
        window.removeEventListener('pageshow', surPageshow);
        setBusy(false);
        const connecte = await apiRef.current.etat().then((r) => r.etat.connecte, () => null);
        if (connecte && connecte.coupee !== true) return;
        setPageRetrouvee(true);
        setContactPerdu(true);
        signaler({ etape: 'page_retrouvee' });
      };
      const surVisibilite = () => { if (document.visibilityState === 'visible') void retrouvee(); };
      const surPageshow = (e: PageTransitionEvent) => { if (e.persisted) void retrouvee(); };
      document.addEventListener('visibilitychange', surVisibilite);
      window.addEventListener('pageshow', surPageshow);
      window.location.assign(url);
    } catch {
      // Une API sans la route (404), sans la configuration (503), ou qui ne l'ouvre pas encore au lien de l'IA (401, 403) : la
      // page revient à la fenêtre pour la suite de l'onglet. Un lien vraiment refusé, sa page le lit elle-même, par l'état.
      couperRedirection();
      void envoyer({ etape: 'fenetre_non_ouverte', cause: 'autre' });
      setError(t('La connexion n’a pas pu partir chez Meta : touchez de nouveau le bouton.', 'The connection could not leave for Meta: tap the button again.'));
      setBusy(false);
    }
  }

  async function connect(o: OptionsConnexion = {}) {
    if (!cfg?.enabled || busy) return;
    // 🔴 La fenêtre du partenaire, jamais une connexion directe à sa place : le client a choisi de ne pas payer Meta avec
    // sa carte. Sans identifiant de la solution (une configuration lue avant que l'option soit payée), rien ne s'ouvre.
    const solution = o.parLaLigne === true ? (cfg.solutionId ?? null) : null;
    if (o.parLaLigne === true && solution === null) {
      setError(t('La connexion sans carte chez Meta n’est pas encore ouverte : rechargez la page.', 'Connecting without a card at Meta is not open yet: reload the page.'));
      return;
    }
    // 🔴 SUR TÉLÉPHONE, LA REDIRECTION (2026-12-21) : l'onglet part chez Meta et Meta le renvoie sur notre API avec le code,
    // sans le lien entre deux onglets que le passage dans WhatsApp Business cassait. Pour l'application gardée seulement :
    // le code d'un numéro fourni s'affiche sur NOTRE page, que l'onglet quitterait. Pas pour la ligne de crédit (la
    // fenêtre du partenaire).
    const redirigeable = o.coexistence === true && solution === null;
    // Un clic, une ouverture : le secours par redirection après un script bloqué n'est pas une reprise du client.
    ouvertureRef.current += 1;
    if (redirigeable && redirectionPossible()) { await partirChezMeta(o.historique === true); return; }
    optionsRef.current = o;
    setBusy(true);
    setError(null);
    setErreurMeta(null);
    setContactPerdu(false);
    erreurRef.current = null;
    fermetureRef.current = false;
    ecranRef.current = null;
    idsRef.current = undefined;
    // Gardée : « pas ouverte » ne part qu'après elle, sinon le serveur pourrait écrire l'ouverture en dernier et lire la
    // réouverture suivante comme une fenêtre « restée sans issue » (relecture du 2026-12-21).
    const ouverture = envoyer({ etape: 'fenetre_ouverte', reprise: ouvertureRef.current > 1, coexistence: o.coexistence === true, parLaLigne: solution !== null });
    fenetreEnCoursRef.current = true;
    try {
      await ouvrirFenetreMeta(cfg.appId, cfg.graphVersion, t, () => window.FB!.login(
        (resp) => {
          fenetreEnCoursRef.current = false;
          void (async () => {
            try {
              const code = resp?.authResponse?.code;
              if (typeof code !== 'string' || code === '') {
                // L'annonce de la fermeture (et son erreur) arrive un peu après le callback : on lui laisse une seconde.
                await waitFor(() => (erreurRef.current !== null || fermetureRef.current ? true : undefined), 1000);
                const issue = issueSansCode({ erreur: erreurRef.current, fermetureAnnoncee: fermetureRef.current });
                if (issue === 'contact_perdu') {
                  setPageRetrouvee(false);
                  setContactPerdu(true);
                  // Le serveur le journalise et alerte Julien (2026-12-15) ; rien n'en dépend ici, une route absente (la
                  // console part au push, avant l'API) ou une panne s'avalent.
                  void Promise.resolve().then(() => apiRef.current.signalerContactPerdu()).catch(() => {});
                  return;
                }
                signaler(issue === 'erreur'
                  ? { etape: 'fenetre_erreur', code: erreurRef.current ?? '' }
                  : { etape: 'fenetre_annulee', ...(ecranRef.current !== null ? { ecran: ecranRef.current } : {}) });
                setErreurMeta(erreurRef.current);
                setError(t('Connexion Meta annulée ou refusée.', 'Meta connection cancelled or denied.'));
                return;
              }
              setValidation(true);
              // La session info (waba/numéro) peut arriver juste après le callback : on lui laisse 6 s.
              //
              // Son ABSENCE n'est plus une erreur. Meta ne l'émet que lorsque la popup exécute vraiment les
              // étapes de configuration : un client qui rouvre un parcours DÉJÀ abouti n'obtient qu'un code, et
              // se retrouvait alors bloqué définitivement, sans aucun recours (mesuré le 2026-08-17). On envoie
              // donc le code seul, et le serveur retrouve le compte et le numéro à partir du token.
              const ids = await waitFor(() => idsRef.current, 6000);
              const res = await apiRef.current.completer({ code, ...(ids ?? {}), ...(solution !== null ? { parLaLigne: true } : {}), ...(o.historique === true ? { historique: true } : {}) });
              // Les avertissements REMONTENT : la zone de connexion est démontée dès que l'espace a un numéro,
              // donc les garder ici reviendrait à les effacer au moment de les afficher.
              onConnected(res.warnings ?? []);
            } catch (err) {
              setError(err instanceof Error ? err.message : t('Connexion impossible', 'Connection failed'));
            } finally {
              setValidation(false);
              setBusy(false);
            }
          })();
        },
        // Les options de la fenêtre, la coexistence et la solution du partenaire : `@/lib/fenetre-meta`.
        optionsFenetreMeta(cfg.configId, o.coexistence === true, solution),
      ));
    } catch (err) {
      fenetreEnCoursRef.current = false;
      // La fenêtre ne s'est pas ouverte (2026-12-21, nbgpp1) : la dire, avec sa cause, clôt l'ouverture signalée plus haut ;
      // sans elle, le serveur lisait la réouverture suivante comme une fenêtre « restée sans issue ».
      const cause = err instanceof SdkFacebookIndisponible ? err.raison : 'autre';
      const close = ouverture.then(() => envoyer({ etape: 'fenetre_non_ouverte', cause }));
      // Le script de Facebook bloqué sur un ordinateur : la redirection s'en passe. Sous la marque d'essai seulement.
      if (err instanceof SdkFacebookIndisponible && redirigeable && secoursParRedirection()) {
        await close;
        await partirChezMeta(o.historique === true);
        return;
      }
      setError(err instanceof Error ? err.message : t('Connexion impossible', 'Connection failed'));
      setBusy(false);
    }
  }

  const reprendre = () => { void connect(optionsRef.current); };

  // La fenêtre finie, le serveur termine (`validation`) : la personne n'est plus bloquée.
  return { cfg, busy, peutEtreBloquee, toujoursLa: toujoursLa && !validation, error, erreurMeta, validation, contactPerdu, pageRetrouvee, reprendre, connect };
}

/** Un départ raté (l'API sans la route ou sans sa configuration) : la fenêtre de Meta sert pour la suite de l'onglet. */
const CLE_REDIRECTION_COUPEE = 'mm.redirection.coupee';

/**
 * La redirection s'applique-t-elle à cet onglet ? Tout téléphone (Julien, 2026-12-22, après son essai réel), sauf après un
 * départ raté dans l'onglet.
 */
export function redirectionPossible(): boolean {
  if (typeof window === 'undefined' || !estTelephone(window)) return false;
  try {
    return window.sessionStorage.getItem(CLE_REDIRECTION_COUPEE) !== '1';
  } catch {
    return true;
  }
}

/** La marque d'essai du secours par redirection, gardée pour l'onglet (`?essai=redirection`). */
const CLE_ESSAI_REDIRECTION = 'mm.essai.redirection';

/**
 * Quand le navigateur bloque le script de Facebook, l'onglet peut-il partir chez Meta à la place de la fenêtre ?
 * 🔴 Sous la marque d'essai seulement (2026-12-23) : l'essai 378 a vu Meta finir la redirection d'un ORDINATEUR sur son
 * WhatsApp Manager, sans rendre le code. Le client aurait tout fait pour rien. Celle du téléphone aboutit (2026-12-22),
 * et rien ne dit encore de quel côté tombe un ordinateur avec l'application gardée : l'essai réel ouvre, ou retire.
 */
export function secoursParRedirection(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (new URLSearchParams(window.location.search).get('essai') === 'redirection') window.sessionStorage.setItem(CLE_ESSAI_REDIRECTION, '1');
    return window.sessionStorage.getItem(CLE_ESSAI_REDIRECTION) === '1' && window.sessionStorage.getItem(CLE_REDIRECTION_COUPEE) !== '1';
  } catch {
    return false;
  }
}

function couperRedirection(): void {
  try { window.sessionStorage.setItem(CLE_REDIRECTION_COUPEE, '1'); } catch { /* stockage refusé : le bouton retentera */ }
}

/** Une seule « page ouverte » par espace et par demi-heure et par onglet : l'Accueil se remonte à chaque navigation. */
const RETENUE_PAGE_OUVERTE_MS = 30 * 60_000;

/**
 * LA PAGE DE CONNEXION MONTRÉE (le parcours disséqué, relecture du lot 2) : signalée par l'écran qui montre vraiment la
 * zone de connexion, SANS numéro relié, et jamais par le hook, que l'Accueil monte pour tous les espaces. Sans elle, un
 * client venu jusqu'à la page sans ouvrir la fenêtre de Meta n'apparaissait nulle part (l'espace AITZKA, 2026-12-15).
 * Au mieux, une fois par demi-heure et par onglet (`sessionStorage`) : le journal de l'espace n'a pas à compter ses visites.
 */
export function useSignalerPageOuverte(tenantId: string, api: Pick<ApiConnexionNumero, 'signalerEtape'>, affichee: boolean): void {
  const apiRef = useRef(api);
  apiRef.current = api;
  useEffect(() => {
    if (!affichee) return;
    const cle = `mm.parcours.page_ouverte.${tenantId}`;
    try {
      const avant = Number(window.sessionStorage.getItem(cle) ?? '0');
      if (Date.now() - avant < RETENUE_PAGE_OUVERTE_MS) return;
      window.sessionStorage.setItem(cle, String(Date.now()));
    } catch {
      // Un stockage refusé (navigation privée stricte) : on signale quand même, au pire une ligne de plus.
    }
    void Promise.resolve().then(() => apiRef.current.signalerEtape({ etape: 'page_ouverte' })).catch(() => {});
  }, [tenantId, affichee]);
}
