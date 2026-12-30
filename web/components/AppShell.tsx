'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getSession, clearSession, saveSession, type Session } from '@/lib/session';
import { countUnreadConversations, ecrirePreferencesEmails, getMe, getSettings } from '@/lib/api';
import { Logo, LogoComplet } from './Logo';
import { AccountMenu } from './AccountMenu';
import { LocaleToggle } from './LocaleToggle';
import { MenuAide } from './MenuAide';
import { BoutonAide } from './BoutonAide';
import { PanneauCsm } from './PanneauCsm';
import { CSM_OUVRIR_EVENT, CsmOuvrable } from './DemanderAuCsm';
import { CSM_ECRAN_A_JOUR_EVENT } from '@/lib/api-csm';
import { TESTID_CSM } from '@/lib/partage/cibles-console';
import { AccueilBienvenue } from './AccueilBienvenue';
import { VisiteConsole } from './VisiteConsole';
import { GuideCompagnon } from './GuideCompagnon';
import { BIENVENUE_EVENT, VISITE_EVENT } from '@/lib/accueil-console';
import { GUIDE_EVENT } from '@/lib/guide/parcours';
import { BandeauAbonnement } from './BandeauAbonnement';
import { BandeauAgence } from './BandeauAgence';
import { BandeauEssai } from './BandeauEssai';
import { BandeauLigneCredit } from './BandeauLigneCredit';
import { BandeauSessionExpiree } from './BandeauSessionExpiree';
import { CoquilleAgence, type OngletAgence } from './CoquilleAgence';
import { EncartOffre } from './EncartOffre';
import { EssaiTermine } from './EssaiTermine';
import { Icone } from './Icone';
import { VoileTiroir } from './Flottant';
import { useTiroirRetour } from '@/lib/use-tiroir-retour';
import { UtiliserAvecIA } from './UtiliserAvecIA';
import { HorsZoneLangue, ZoneLangue, useT } from '@/lib/i18n';
import { ATTENDENT_EVENT, notifier, sonner, useCloche, vientDEntrer } from '@/lib/guet';
import { nomSansProfil } from '@/lib/partage/visiteur';
import { repeterAvecGigue, repeterHorsPage } from '@/lib/poll';
import { arbresNav, groupesAOuvrir, ongletDeLaPage, accesAutorise, navPourRole, navPourOffre, navQuantiBoutique, navSansFactures, navSansHubspot, navSansKlaviyo, navSansShopify, navSansWoocommerce, navAvecLiveChat, fonctionDeLaPage, premiereDestination, type NavEntree, type Onglet } from '@/lib/nav';
import { lireShopify } from '@/lib/api-shopify';
import { KLAVIYO_BRANCHEMENT_EVENT, lireKlaviyo, type BranchementKlaviyo } from '@/lib/api-klaviyo';
import { lireWoo } from '@/lib/api-woocommerce';
import { useOffre } from '@/lib/use-offre';
import { enEspaceAgence, clientOuvert } from '@/lib/espace-agence';
import { connexionPuisIci } from '@/lib/lien-espace';
import { ACCES_SUSPENDU_EVENT, MARQUE_ESPACE_EVENT, OFFRE_REFUSEE_EVENT, agenceDuMarchand, constatDuRefus, essaiTerminePour, phraseInclusDans, phraseSansAdresse, type FonctionOffre, type RefusOffre } from '@/lib/offre';

/** Les pages de la console qu'une agence lit dans SA coquille, et l'onglet qu'elles y allument. */
const ONGLET_D_AGENCE: Partial<Record<Tab, OngletAgence | 'aucun'>> = { admin: 'equipe', compte: 'aucun', support: 'aucun', 'api-keys': 'aucun', 'api-docs': 'aucun', mcp: 'aucun' };
type Tab = 'accueil' | 'perf-synthese' | 'quanti-messages' | 'quanti-couts' | 'quanti-funnel' | 'quanti-performance' | 'quanti-shopify' | 'dashboard-quali' | 'dashboard-tableaux' | 'contacts' | 'campagnes' | 'chaine' | 'publicites' | 'widgets' | 'workflows' | 'automations' | 'automations-shopify' | 'automations-hubspot' | 'automations-klaviyo' | 'automations-woocommerce' | 'mba-settings' | 'agents' | 'templates' | 'flows' | 'tags' | 'fields' | 'nodes' | 'email-templates' | 'rcs-messages' | 'inbox' | 'admin' | 'email-accounts' | 'support' | 'api-docs' | 'api-keys' | 'mcp' | 'webhooks-sortants' | 'webhooks' | 'connecteurs' | 'connecteurs-mcp' | 'integrations' | 'parametres' | 'parametres-medias' | 'parametres-factures' | 'securite' | 'securite-consentement' | 'securite-ia' | 'securite-audit' | 'securite-erreurs' | 'compte' | 'offre';

// Le modèle d'entrée, le calcul de la chaîne d'ancêtres ET LES QUATRE LISTES vivent dans `lib/nav.ts` : le
// modèle est récursif depuis que la barre a trois niveaux, et les listes ont suivi le 2026-09-11 parce que
// cette barre est la CARTE de la console. Tout s'y teste sans monter de composant.

/**
 * La fenêtre de bienvenue fermée par la croix pendant CETTE visite de la console : elle ne se rouvre pas à chaque page
 * (la coquille se remonte à chaque navigation), mais revient au prochain chargement, puisque rien n'est marqué.
 */
let bienvenueFermeeIci = false;

/**
 * LE PANNEAU DU CSM OUVERT, d'un écran à l'autre (lot 4 du CSM virtuel) : la coquille se remonte à chaque page, l'état vit
 * dans l'onglet (`sessionStorage`, une commodité : illisible ou bloqué, le panneau reste fermé). La séance, elle, vit au
 * serveur.
 */
const CLE_CSM_OUVERT = 'mm.csm.ouvert';

function lireCsmOuvert(): boolean {
  try { return window.sessionStorage.getItem(CLE_CSM_OUVERT) === '1'; } catch { return false; }
}

function ecrireCsmOuvert(ouvert: boolean): void {
  try {
    if (ouvert) window.sessionStorage.setItem(CLE_CSM_OUVERT, '1');
    else window.sessionStorage.removeItem(CLE_CSM_OUVERT);
  } catch {
    // Stockage bloqué : le panneau ne suivra pas d'un écran à l'autre, rien d'autre ne change.
  }
}

/** Intervalle de rafraîchissement de la pastille de non-lus. Assez court pour qu'un message vu sur le
 *  téléphone apparaisse vite, assez long pour ne pas marteler l'API depuis toutes les pages. */
const UNREAD_POLL_MS = 30_000;
/** Le même relevé quand la cloche de l'Inbox est allumée : sur un site, on attend une minute ou deux, puis on part. */
const CLOCHE_POLL_MS = 10_000;

/**
 * Événement « le nombre de non-lus a bougé », émis par l'inbox quand elle marque un fil lu. Sans lui, la
 * pastille resterait allumée jusqu'à 30 s après que l'opérateur a ouvert la conversation.
 */
export const UNREAD_CHANGED_EVENT = 'mba:unread-changed';

/**
 * Une boutique Shopify par espace, lue une fois par chargement de la console (les entrées Quantitatif > Shopify et
 * Scénario > Automation > Shopify).
 */
const BOUTIQUE_PAR_ESPACE = new Map<string, boolean>();
/** Une boutique WooCommerce dans l'espace (branchée ou coupée, ses commandes restent) : Quantitatif la sert (lot 3). */
const BOUTIQUE_WOO_PAR_ESPACE = new Map<string, boolean>();
/** Un portail HubSpot relié par espace, lu une fois par chargement de la console (l'entrée Scénario > Automation > HubSpot). */
const PORTAIL_PAR_ESPACE = new Map<string, boolean>();
/**
 * Klaviyo branché par espace (l'entrée Scénario > Automation > Klaviyo), lu une fois par chargement de la console, puis
 * tenu à jour par l'annonce d'un branchement ou d'un débranchement depuis la carte (`KLAVIYO_BRANCHEMENT_EVENT`).
 */
const KLAVIYO_PAR_ESPACE = new Map<string, boolean>();
/** Une boutique WooCommerce branchée par espace (l'entrée Scénario > Automation > WooCommerce), lue une fois par chargement. */
const WOO_PAR_ESPACE = new Map<string, boolean>();

interface PropsCoquille {
  active: Tab;
  fullBleed?: boolean;
  /**
   * La page garde son défilement et ses marges, mais sans la largeur `liste` : elle prend tout l’écran. Pour les pages
   * qui déplient un scénario sous leur liste (automations Shopify et HubSpot, Julien, 2026-11-21 : « ça fait vraiment
   * petit ») : le canevas du builder a besoin de la largeur, la page n’a pas besoin de la hauteur de la coquille.
   */
  pleineLargeur?: boolean;
  /**
   * La fonction de l'offre qu'exige cette page quand sa clé de menu ne la porte pas (lot 6) : une sous-page qui partage
   * la clé d'un écran ouvert, comme la connexion Salesforce sous Paramètres. Sinon, la carte de la barre la donne.
   */
  fonction?: FonctionOffre;
  children: (session: Session) => React.ReactNode;
}

/** En arabe, la coquille reste en anglais et de gauche à droite ; le contenu de la page suit sa zone (`ZoneLangue`, dans `<main>`). */
export function AppShell(props: PropsCoquille) {
  return <HorsZoneLangue><Coquille {...props} /></HorsZoneLangue>;
}

/**
 * Coquille commune : garde d'auth + RBAC, SIDEBAR gauche (nav rôle-aware) + header (menu Compte à droite)
 * + contenu pleine largeur. RBAC : seule l'inbox est ouverte à l'agent ; tout le reste exige admin (la
 * vraie autorité reste le serveur, on évite juste d'afficher une page interdite).
 */
function Coquille({ active, fullBleed = false, pleineLargeur = false, fonction, children }: PropsCoquille) {
  const router = useRouter();
  const t = useT();
  const [session, setSession] = useState<Session | null>(null);
  const tiroir = useTiroirRetour();
  const [unread, setUnread] = useState(0);
  /** L'espace a-t-il une boutique Shopify (connectée ou coupée) ? `null` tant que ce n'est pas lu : l'entrée reste cachée. */
  const [boutique, setBoutique] = useState<boolean | null>(null);
  const [boutiqueWoo, setBoutiqueWoo] = useState<boolean | null>(null);
  /** Un portail HubSpot est-il relié à l'espace ? `null` tant que ce n'est pas lu : l'entrée reste cachée. */
  const [portail, setPortail] = useState<boolean | null>(null);
  /** Klaviyo est-il branché dans Tools > Intégrations ? `null` tant que ce n'est pas lu : l'entrée reste cachée. */
  const [klaviyo, setKlaviyo] = useState<boolean | null>(null);
  /** Une boutique WooCommerce est-elle branchée ? `null` tant que ce n'est pas lu : l'entrée reste cachée. */
  const [woo, setWoo] = useState<boolean | null>(null);
  // Le dernier refus de l'offre (402, lot 6) : la phrase du serveur, affichée en bandeau avec le lien vers `/offre`.
  const [refusOffre, setRefusOffre] = useState<RefusOffre | null>(null);
  /** Un membre en trop (lot 6, B2a) : la garde refuse chacune de ses requêtes ; la page entière le dit. */
  const [accesSuspendu, setAccesSuspendu] = useState<RefusOffre | null>(null);
  /** La fenêtre de bienvenue (plan 2026-11-19-accueil-pro) : `/me` dit qu'elle est à montrer. */
  const [bienvenue, setBienvenue] = useState(false);
  /** La visite de la console, lancée par la fenêtre ou par le panneau d'aide (`VISITE_EVENT`). */
  const [visite, setVisite] = useState(false);
  /** Le panneau du CSM : fermé au premier rendu (le serveur ne lit pas l'onglet), relu dans l'onglet au montage. */
  const [csmOuvert, setCsmOuvert] = useState(false);
  useEffect(() => { setCsmOuvert(lireCsmOuvert()); }, []);
  /** La bulle d'aide, ouverte par son bouton rond ou par le menu « Aide » ; le panneau du CSM prend sa place. */
  const [bulleOuverte, setBulleOuverte] = useState(false);
  const basculerCsm = (ouvert: boolean): void => {
    ecrireCsmOuvert(ouvert); setCsmOuvert(ouvert); setBulleOuverte(false);
    if (!ouvert) setAmorceCsm(null); // rouvert plus tard, le panneau ne réécrit pas une demande déjà envoyée
  };
  /** Une demande préparée hors du panneau (la carte de l'Accueil, un écran vide) : le panneau s'ouvre, sa saisie déjà écrite. */
  const [amorceCsm, setAmorceCsm] = useState<{ phrase: string } | null>(null);
  useEffect(() => {
    const ouvrir = (e: Event): void => { setAmorceCsm({ phrase: (e as CustomEvent<string>).detail }); basculerCsm(true); };
    window.addEventListener(CSM_OUVRIR_EVENT, ouvrir);
    return () => window.removeEventListener(CSM_OUVRIR_EVENT, ouvrir);
  }, []);
  /**
   * La version du contenu de la page : le panneau du CSM la fait monter quand il vient d'écrire l'objet que l'écran
   * affiche (4.4), et la page, remontée, relit ses données. La coquille et le panneau, eux, restent.
   */
  const [versionContenu, setVersionContenu] = useState(0);
  useEffect(() => {
    const remonter = (): void => setVersionContenu((v) => v + 1);
    window.addEventListener(CSM_ECRAN_A_JOUR_EVENT, remonter);
    return () => window.removeEventListener(CSM_ECRAN_A_JOUR_EVENT, remonter);
  }, []);
  /**
   * L'OFFRE DE L'ESPACE (lot 6) : `undefined` tant qu'elle n'est pas lue, `null` si elle est inconnue (API plus ancienne,
   * panne), et alors RIEN n'est grisé. Elle ne fait qu'éviter d'ouvrir un écran dont chaque geste serait refusé : la
   * barrière est le 402 du serveur.
   */
  const vueOffre = useOffre(session?.tenantId ?? null);
  const agenceTenante = agenceDuMarchand(vueOffre);
  useEffect(() => {
    if (vueOffre) window.dispatchEvent(new CustomEvent(MARQUE_ESPACE_EVENT, { detail: vueOffre.agence?.role === 'marchand' ? vueOffre.agence : null }));
  }, [vueOffre]);
  const ouvertes: ReadonlySet<FonctionOffre> | null = vueOffre ? vueOffre.fonctions : null;
  /** Le Live Chat est permis à cet espace : la barre le nomme, et une Free y règle ses bulles. */
  const liveChat = vueOffre?.chatDuSite === true;
  const fonctionOuverte = (f: FonctionOffre): boolean => ouvertes === null || ouvertes.has(f);
  /**
   * La fenêtre de bienvenue et « Bien démarrer » (plan 2026-11-24-guide-demarrage) : jamais en Free (sans console), ni pour
   * une session d'observation, ni tant que l'offre n'est pas lue. La MÊME condition pour la fenêtre, la carte de l'Accueil
   * et l'entrée de l'aide : un bouton qui rouvre une fenêtre qui ne s'ouvre pas serait un bouton mort.
   */
  const bienDemarrerOuvert = !!session && !session.observation && !!vueOffre && vueOffre.offre !== 'free';
  /**
   * LE CSM DE LA CONSOLE (lot 4 du CSM virtuel) : un administrateur, dans les mêmes conditions que « Bien démarrer », d'une
   * offre qui a les assistants de configuration (la route le refuse sinon, `toutes('assistants')`).
   */
  const csmPossible = bienDemarrerOuvert && session?.role === 'admin' && fonctionOuverte('assistants');

  // Les quatre listes de la barre vivent dans `lib/nav.ts` depuis le 2026-09-11 : elles sont la CARTE
  // de la console, et un composant ne se lit pas de l’extérieur. Le compte de non-lus leur est passé
  // ici, parce que c’est une valeur d’exécution et pas une propriété de la carte.
  const { console: NAV_CONSOLE, inbox: NAV_INBOX, perf: NAV_PERF, adminBas: NAV_ADMIN_BAS } = arbresNav(t, unread);

  /** Les trois arbres, dans l'ordre de recherche de `ongletDeLaPage`. Le bloc bas appartient à la Console. */
  const ARBRES: Record<Onglet, NavEntree[]> = {
    console: [...NAV_CONSOLE, ...NAV_ADMIN_BAS],
    inbox: NAV_INBOX,
    perf: NAV_PERF,
  };
  const onglet = ongletDeLaPage(ARBRES, active);

  // LES GROUPES ACTIFS, DÉDUITS de la nav ci-dessus (`lib/nav.ts`) : ceux qui MÈNENT à la page, plus la page
  // elle-même quand c'est un groupe (la page d'accueil de Sécurité en est une, cf. `groupesAOuvrir`). Deux
  // choses en vivent : les groupes à SURLIGNER et ceux à DÉPLIER. Elles étaient écrites à la main ; un
  // groupe oublié dans l'une laissait sa page active invisible, l'autre le gardait replié.
  //
  // ⚠️ Calculée dans l'arbre de l'onglet COURANT, pas dans leur union : deux arbres pourraient porter un
  // groupe de même clé, et l'union ferait déplier celui du mauvais onglet.
  const chemin = groupesAOuvrir(ARBRES[onglet], active);

  // Groupes repliables : ouverts au départ sur TOUTE la chaîne de la page active (à trois niveaux, n'ouvrir
  // que le premier laisserait la page dans un sous-menu encore replié). `active` est une prop stable, donc
  // pas de flicker : l'état initial est déjà bon au 1er rendu.
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(
    () => Object.fromEntries(chemin.map((k) => [k, true])),
  );

  /**
   * L'ACCÈS À CET ÉCRAN, DÉRIVÉ DE `accesAutorise` (`lib/nav.ts`) ET DE RIEN D'AUTRE.
   *
   * 🔴 CETTE GARDE DISAIT « tout ce qui n'est pas l'inbox est réservé aux admins », ET C'ÉTAIT TROP LARGE
   * DEPUIS LE 2026-09-13. Le centre de Sécurité a livré une route ouverte à `admin` ET `manager` (la liste
   * des désabonnés), la PREMIÈRE du dépôt à nommer ce rôle : elle était INERTE, parce qu'un manager était
   * renvoyé à l'inbox avant même que la page ne se monte. Trouvé en revue du chantier complet le
   * 2026-09-14, tranché par Julien le même jour : « ouvre la console aux managers sur les écrans de
   * conformité ».
   *
   * ⚠️ C'EST UN CONFORT, PAS UN CONTRÔLE : la barrière est le `preHandler` du serveur, et elle seule.
   * Celle-ci existe pour ne pas promettre une porte fermée.
   */
  const autorise = (role: string): boolean => accesAutorise(active, role);

  useEffect(() => {
    const s = getSession();
    if (!s) {
      router.replace(connexionPuisIci());
      return;
    }
    if (!accesAutorise(active, s.role)) {
      router.replace('/inbox');
      return;
    }
    setSession(s);
  }, [router, active]);

  /**
   * 🔴 LE RÔLE EFFECTIF (spec Business, jaune 4 de la relecture de A) : en Pro, tout membre est administrateur, et le serveur
   * l'applique à chaque requête. La session garde le rôle de sa connexion : `/me` rend l'effectif, relu à chaque page, et la
   * session se met à jour s'il a changé (une offre posée ou retirée depuis la connexion). Un échec garde le rôle connu.
   */
  useEffect(() => {
    if (!session || session.observation) return;
    let alive = true;
    getMe(session.tenantId)
      .then((me) => {
        if (alive && me.accueilAFaire === true && !bienvenueFermeeIci) setBienvenue(true);
        // Une réponse sans rôle lisible (une API plus ancienne) garde le rôle connu.
        if (!alive || typeof me.role !== 'string' || me.role === '' || me.role === session.role) return;
        const frais = { ...session, role: me.role };
        saveSession(frais);
        setSession(frais);
        // Un rôle qui baisse (un Business reposé sur un ex-Pro) ferme peut-être cet écran : on part vers l'Inbox plutôt
        // que de laisser une page vide (jaune 1 de la relecture de B).
        if (!accesAutorise(active, me.role)) router.replace('/inbox');
      })
      .catch(() => { /* le rôle de la session reste */ });
    return () => { alive = false; };
  }, [session, active, router]);

  // Pastille de non-lus : relevée à l'arrivée puis toutes les 30 s. Échec silencieux (0) : une pastille est
  // une information d'appoint, elle ne doit jamais faire apparaître une erreur en travers du menu.
  // 🔴 PAS AVANT D'AVOIR LU L'OFFRE, ET JAMAIS QUAND ELLE FERME L'INBOX (lot 6) : la route des non-lus vit dans le module
  // de l'Inbox, une Base y prendrait un 402 toutes les 30 s, et le bandeau du refus sur chaque page.
  const inboxLisible = vueOffre !== undefined && fonctionOuverte('inbox');
  // La cloche allumée (`ClocheInbox`), le même relevé fait le guet, plus souvent et hors de la page : une conversation qui vient d'entrer
  // dans « À traiter » sonne et notifie, où qu'on soit dans la console. Jamais chez l'espace d'un client qu'on observe.
  const cloche = useCloche() && session?.observation === undefined;
  useEffect(() => {
    if (!session || !inboxLisible) return;
    let alive = true;
    const lire = () => {
      countUnreadConversations(session.tenantId, cloche)
        .then(({ count, attente }) => {
          if (!alive) return;
          setUnread(count);
          window.dispatchEvent(new CustomEvent(ATTENDENT_EVENT, { detail: count }));
          if (!attente || !vientDEntrer(session.tenantId, attente)) return;
          sonner();
          const nom = attente.nom ?? t(...nomSansProfil(attente.waId));
          notifier(
            { titre: t(`À traiter : ${nom}`, `To handle: ${nom}`), corps: attente.apercu ?? '', marque: `${attente.id}:${attente.depuis}` },
            () => router.push(`/inbox?c=${attente.id}`),
          );
        })
        .catch(() => { /* pastille muette */ });
    };
    lire();
    const arreter = cloche ? repeterHorsPage(lire, CLOCHE_POLL_MS) : repeterAvecGigue(lire, UNREAD_POLL_MS);
    window.addEventListener(UNREAD_CHANGED_EVENT, lire);
    return () => { alive = false; arreter(); window.removeEventListener(UNREAD_CHANGED_EVENT, lire); };
  }, [session, inboxLisible, cloche, t, router]);

  // Quantitatif > Shopify (plan 2026-10-30, lot 2) et Scénario > Automation > Shopify (menu « Scénario », lot 7) n'existent
  // que pour un espace qui a une boutique. Lue par un admin dont l'offre ouvre l'écran : sur l'onglet Performance, les
  // statistiques ; sur la Console, la console (la Free n'a ni l'une ni l'autre : la carte Shopify, route d'admin, lui
  // vaudrait un refus). Une fois par espace (`BOUTIQUE_PAR_ESPACE`) ; une panne cache les entrées.
  const lireLaBoutique = session?.role === 'admin' && vueOffre !== undefined
    && ((onglet === 'perf' && fonctionOuverte('statistiques')) || (onglet === 'console' && fonctionOuverte('console')));
  useEffect(() => {
    if (!session || !lireLaBoutique) return;
    const connue = BOUTIQUE_PAR_ESPACE.get(session.tenantId);
    if (connue !== undefined) { setBoutique(connue); return; }
    let alive = true;
    lireShopify(session.tenantId)
      .then((e) => { const b = e?.boutique != null; BOUTIQUE_PAR_ESPACE.set(session.tenantId, b); if (alive) setBoutique(b); })
      .catch(() => { if (alive) setBoutique(false); });
    return () => { alive = false; };
  }, [session, lireLaBoutique]);

  // Sans boutique Shopify, une boutique WooCommerce (lot 3) : Quantitatif la sert sous son nom. Lue sur l'onglet Performance
  // seulement, par la même porte ; une panne cache l'entrée.
  useEffect(() => {
    if (!session || !lireLaBoutique || onglet !== 'perf' || boutique !== false) return;
    const connue = BOUTIQUE_WOO_PAR_ESPACE.get(session.tenantId);
    if (connue !== undefined) { setBoutiqueWoo(connue); return; }
    let alive = true;
    lireWoo(session.tenantId)
      .then((v) => { const b = v.boutique !== null; BOUTIQUE_WOO_PAR_ESPACE.set(session.tenantId, b); if (alive) setBoutiqueWoo(b); })
      .catch(() => { if (alive) setBoutiqueWoo(false); });
    return () => { alive = false; };
  }, [session, lireLaBoutique, onglet, boutique]);

  // Scénario > Automation > HubSpot n'existe qu'avec un portail relié (menu « Scénario », lot 7). Lu sur la Console, par un
  // admin dont l'offre l'ouvre, dans les réglages de l'espace (`hubspotPortalConnecte`, comme l'écran Automation) : la
  // même lecture du connecteur que l'état du compte, sans ses deux appels chez Meta. Une fois par espace ; un connecteur
  // qui se réveille (le drapeau absent) ou une panne cachent l'entrée sans rien retenir : la page suivante relit.
  const lireLePortail = onglet === 'console' && session?.role === 'admin' && vueOffre !== undefined && fonctionOuverte('console');
  useEffect(() => {
    if (!session || !lireLePortail) return;
    const connu = PORTAIL_PAR_ESPACE.get(session.tenantId);
    if (connu !== undefined) { setPortail(connu); return; }
    let alive = true;
    getSettings(session.tenantId)
      .then((s) => {
        const relie = s?.hubspotPortalConnecte;
        if (typeof relie === 'boolean') PORTAIL_PAR_ESPACE.set(session.tenantId, relie);
        if (alive) setPortail(relie === true);
      })
      .catch(() => { if (alive) setPortail(false); });
    return () => { alive = false; };
  }, [session, lireLePortail]);

  // Scénario > Automation > Klaviyo n'existe qu'avec Klaviyo branché (décision de Julien, 2026-12-04). Lu comme le portail
  // HubSpot (sur la Console, par un admin dont l'offre l'ouvre : la carte est une route d'admin de la console), par la vue
  // de la carte. Une fois par espace ; une panne cache l'entrée sans rien retenir.
  useEffect(() => {
    if (!session || !lireLePortail) return;
    const connu = KLAVIYO_PAR_ESPACE.get(session.tenantId);
    if (connu !== undefined) { setKlaviyo(connu); return; }
    let alive = true;
    lireKlaviyo(session.tenantId)
      .then((v) => { KLAVIYO_PAR_ESPACE.set(session.tenantId, v.branchee); if (alive) setKlaviyo(v.branchee); })
      .catch(() => { if (alive) setKlaviyo(false); });
    return () => { alive = false; };
  }, [session, lireLePortail]);

  // Brancher ou débrancher Klaviyo sur la carte fait apparaître ou disparaître l'entrée tout de suite, sans recharger.
  useEffect(() => {
    const change = (e: Event): void => {
      const d = (e as CustomEvent<BranchementKlaviyo>).detail;
      KLAVIYO_PAR_ESPACE.set(d.tenantId, d.branchee);
      if (session?.tenantId === d.tenantId) setKlaviyo(d.branchee);
    };
    window.addEventListener(KLAVIYO_BRANCHEMENT_EVENT, change);
    return () => window.removeEventListener(KLAVIYO_BRANCHEMENT_EVENT, change);
  }, [session]);

  // Scénario > Automation > WooCommerce n'existe qu'avec une boutique branchée (lot 2) : lu comme Klaviyo, par la vue de la
  // carte, une fois par espace ; une panne cache l'entrée sans rien retenir.
  useEffect(() => {
    if (!session || !lireLePortail) return;
    const connu = WOO_PAR_ESPACE.get(session.tenantId);
    if (connu !== undefined) { setWoo(connu); return; }
    let alive = true;
    lireWoo(session.tenantId)
      .then((v) => {
        const branchee = v.boutique !== null && v.boutique.etat === 'connectee';
        WOO_PAR_ESPACE.set(session.tenantId, branchee);
        if (alive) setWoo(branchee);
      })
      .catch(() => { if (alive) setWoo(false); });
    return () => { alive = false; };
  }, [session, lireLePortail]);

  useEffect(() => {
    const refuse = (e: Event): void => setRefusOffre((e as CustomEvent<RefusOffre>).detail);
    window.addEventListener(OFFRE_REFUSEE_EVENT, refuse);
    return () => window.removeEventListener(OFFRE_REFUSEE_EVENT, refuse);
  }, []);

  useEffect(() => {
    const suspendu = (e: Event): void => setAccesSuspendu((e as CustomEvent<RefusOffre>).detail);
    window.addEventListener(ACCES_SUSPENDU_EVENT, suspendu);
    return () => window.removeEventListener(ACCES_SUSPENDU_EVENT, suspendu);
  }, []);

  useEffect(() => {
    const lancer = (): void => setVisite(true);
    window.addEventListener(VISITE_EVENT, lancer);
    return () => window.removeEventListener(VISITE_EVENT, lancer);
  }, []);

  // La checklist « Bien démarrer » rouverte à la demande (carte de l'Accueil, aide) : un geste explicite, il passe outre
  // une fermeture par la croix pendant cette visite.
  useEffect(() => {
    const ouvrir = (): void => setBienvenue(true);
    window.addEventListener(BIENVENUE_EVENT, ouvrir);
    return () => window.removeEventListener(BIENVENUE_EVENT, ouvrir);
  }, []);

  // Un parcours « Bien démarrer » lancé (`lancerParcours`) ferme le panneau du CSM : sa carte, masquée sous le panneau,
  // doit se montrer au geste qui la lance. Un guide à la fois ; la séance du CSM reste au serveur.
  useEffect(() => {
    const fermer = (): void => { ecrireCsmOuvert(false); setCsmOuvert(false); };
    window.addEventListener(GUIDE_EVENT, fermer);
    return () => window.removeEventListener(GUIDE_EVENT, fermer);
  }, []);

  // Une agence pilote ses clients depuis sa propre coquille : l'accueil de la console n'est que celui d'un marchand.
  const espaceAgence = enEspaceAgence(vueOffre, session);
  useEffect(() => { if (espaceAgence && active === 'accueil') router.replace('/clients'); }, [espaceAgence, active, router]);

  if (!session) return null;
  if (!autorise(session.role)) return null;
  if (espaceAgence && active === 'accueil') return null; // en route vers ses clients
  if (espaceAgence && Object.hasOwn(ONGLET_D_AGENCE, active)) return <CoquilleAgence onglet={ONGLET_D_AGENCE[active]!}>{children}</CoquilleAgence>;
  // L'écran dont le coin bas droit est pris par une barre d'envoi : la bulle d'aide perd son bouton rond et s'ouvre depuis
  // le menu « Aide » de l'entête. Le panneau du CSM ouvert prend ce coin aussi (sa saisie et son bouton « Envoyer »).
  const panneauCsm = csmPossible && csmOuvert;
  const aideDansEntete = active === 'inbox' || panneauCsm;

  function logout() {
    clearSession();
    router.replace('/login');
  }

  /**
   * Un membre en trop (lot 6, B2a, spec § 7) : l'offre de l'espace ne compte plus assez de places, et la garde refuse
   * chacune de ses requêtes. Rien n'est effacé : un administrateur qui reprend le Pro lui rend l'accès.
   */
  if (accesSuspendu) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-50 px-4" data-testid="acces-suspendu">
        <div className="w-full max-w-md rounded-carte border border-ink-200 bg-white p-6 text-sm text-ink-700">
          <h1 className="text-base font-semibold text-ink-900">{t('Votre accès à cet espace est suspendu', 'Your access to this workspace is suspended')}</h1>
          <p className="mt-2" data-testid="acces-suspendu-phrase">{phraseSansAdresse(accesSuspendu.phrase)}</p>
          <p className="mt-2 text-ink-500">
            {t(
              'L’offre de l’espace ne compte plus de place pour vous. Rien n’a été effacé : un administrateur qui passe l’espace en formule Pro vous rend l’accès.',
              'The workspace plan no longer has a seat for you. Nothing was deleted: an administrator who moves the workspace to Pro gives you access back.',
            )}
          </p>
          <div className="mt-4 flex gap-2">
            {/* L'espace repassé en Pro rend l'accès : recharger relance les requêtes, sans se reconnecter. */}
            <button
              type="button"
              onClick={() => window.location.reload()}
              data-testid="acces-suspendu-reessayer"
              className="rounded-controle bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-brand-700"
            >
              {t('Réessayer', 'Try again')}
            </button>
            <button
              type="button"
              onClick={logout}
              data-testid="acces-suspendu-deconnecter"
              className="rounded-controle border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 transition-colors duration-150 hover:bg-ink-50"
            >
              {t('Se déconnecter', 'Sign out')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  /**
   * L'arbre RENDU dans le corps de la barre.
   *
   * 🔴 DISTINCT de `ARBRES`, et la confusion coûte un doublon visible. `ARBRES` sert à la DÉDUCTION de
   * l'onglet : il doit contenir TOUTES les clés, le bloc bas (Developers) compris, sinon ces pages
   * n'appartiendraient à aucun onglet. Mais le bloc bas est rendu à part, collé en bas de la colonne : le
   * passer aussi au corps affichait « Developers » deux fois sur la Console. Attrapé par l'E2E, qui a refusé
   * un sélecteur résolvant à deux éléments.
   */
  // Les entrées d'une source (Shopify, HubSpot, Klaviyo) suivent sa présence. ⚠️ Sauf celle de la PAGE OUVERTE : arrivée par un
  // lien ou un favori sans la source, ou avec une source branchée depuis la dernière lecture (retenue par espace jusqu'au
  // prochain chargement), la page reste située dans la barre, éclairée, au lieu d'un groupe ouvert sur rien.
  const consoleDuCorps = navSansWoocommerce(
    navSansKlaviyo(
      navSansHubspot(
        navSansShopify(NAV_CONSOLE, boutique === true || active === 'automations-shopify'),
        portail === true || active === 'automations-hubspot',
      ),
      klaviyo === true || active === 'automations-klaviyo',
    ),
    woo === true || active === 'automations-woocommerce',
  );
  const NAV_DU_CORPS: Record<Onglet, NavEntree[]> = { console: navAvecLiveChat(consoleDuCorps, liveChat, t), inbox: NAV_INBOX, perf: navQuantiBoutique(NAV_PERF, boutique === true ? 'shopify' : boutiqueWoo === true ? 'woocommerce' : null) };
  // 🔴 FILTRÉ PAR RÔLE, PAR LA MÊME FONCTION QUE LA GARDE. Un manager ne doit pas voir une liste de dossiers
  // qui le renverraient tous à l'inbox : une porte annoncée et fermée est pire qu'une porte absente.
  // Puis MARQUÉ PAR L'OFFRE (lot 6) : un écran que l'offre n'ouvre pas reste dans la barre, grisé, et mène à `/offre`.
  const nav = navPourOffre(navPourRole(NAV_DU_CORPS[onglet], session.role), ouvertes, liveChat);
  const navBas = navPourOffre(navPourRole(navSansFactures(NAV_ADMIN_BAS, agenceTenante !== null), session.role), ouvertes);
  /** La raison d'un écran grisé : l'offre qui l'ouvre, d'après la grille du serveur. */
  const raisonVerrou = (f: FonctionOffre | undefined): string =>
    vueOffre && f ? phraseInclusDans(vueOffre, f, t) : t('Pas dans votre offre.', 'Not in your plan.');

  const itemCls = (on: boolean) =>
    `flex items-center gap-2.5 rounded-controle px-3 py-2 text-sm transition-colors duration-150 ${on ? 'bg-brand-50 font-medium text-brand-700' : 'text-ink-500 hover:bg-ink-100 hover:text-ink-900'}`;
  const subCls = (on: boolean) =>
    `block rounded-controle px-3 py-1.5 text-sm transition-colors duration-150 ${on ? 'bg-brand-50 font-medium text-brand-700' : 'text-ink-500 hover:bg-ink-100 hover:text-ink-900'}`;

  /**
   * Rendu RÉCURSIF d'une liste d'entrées. Trois niveaux existent aujourd'hui (« AI Agent » > « MBA » >
   * « Guide ») et la récursion en accepte davantage sans nouveau code : c'est ce qui évite qu'un
   * quatrième niveau se règle un jour par un troisième bloc copié-collé.
   *
   * Ce qui change avec la profondeur : le premier niveau seul porte une icône et le style « entrée », les
   * suivants prennent le style « sous-entrée » et un retrait. Le reste (repli, surlignage, fermeture du
   * tiroir mobile) est identique partout, donc écrit une seule fois.
   */
  const listeNav = (items: NavEntree[], niveau: number) => (
    <div className={niveau === 1 ? 'space-y-1' : 'space-y-0.5'}>
      {items.map((item) =>
        item.children ? (
          <div key={item.key}>
            <button
              type="button"
              onClick={() => setOpenGroups((s) => ({ ...s, [item.key]: !s[item.key] }))}
              aria-expanded={!!openGroups[item.key]}
              data-testid={`nav-groupe-${item.key}`}
              data-nav={item.key}
              className={
                niveau === 1
                  ? `flex w-full items-center gap-2.5 rounded-controle px-3 py-2 text-sm transition-colors duration-150 hover:bg-ink-100 ${chemin.includes(item.key) ? 'font-medium text-brand-700' : 'text-ink-500'}`
                  : `flex w-full items-center gap-2 rounded-controle px-3 py-1.5 text-sm transition-colors duration-150 hover:bg-ink-100 ${chemin.includes(item.key) ? 'font-medium text-brand-700' : 'text-ink-500'}`
              }
            >
              {item.icone && <Icone nom={item.icone} taille="nav" />}
              {item.label}
              <Icone nom="deplier" taille="petite" className={`ml-auto text-ink-400 transition-transform duration-150 ${openGroups[item.key] ? 'rotate-180' : ''}`} />
            </button>
            {openGroups[item.key] && (
              <div className={`mt-0.5 border-l border-ink-100 pl-2 ${niveau === 1 ? 'ml-[30px]' : 'ml-2'}`}>
                {listeNav(item.children, niveau + 1)}
              </div>
            )}
          </div>
        ) : item.verrouillee ? (
          // Grisé, avec sa raison, et il mène à l'offre : on voit ce que le Pro ajoute au lieu de ne rien voir.
          <Link
            key={item.key}
            href={`/offre?fonction=${item.fonction}`}
            replace={tiroir.ouvert}
            onClick={(e) => tiroir.suivre(e, `/offre?fonction=${item.fonction}`)}
            title={raisonVerrou(item.fonction)}
            data-testid={`nav-verrou-${item.key}`}
            className={`flex items-center rounded-controle text-sm text-ink-400 transition-colors duration-150 hover:bg-ink-100 ${niveau === 1 ? 'gap-2.5 px-3 py-2' : 'gap-2 px-3 py-1.5'}`}
          >
            {/* L'entrée qu'entoure un lien d'écran du CSM, fermée par l'offre comprise (relecture de l'essai 371) : le
                cadenas dit pourquoi, et l'entrée reste là où la chercher. Le lien garde son identifiant, que les e2e visent. */}
            <span data-testid={TESTID_CSM.entreeDuMenu(item.key)} className={`inline-flex items-center ${niveau === 1 ? 'gap-2.5' : 'gap-2'}`}>
              {item.icone && <Icone nom={item.icone} taille="nav" />}
              {item.label}
            </span>
            <Icone nom="cadenas" taille="petite" className="ml-auto" />
          </Link>
        ) : (
          <Link
            key={item.key}
            href={item.href!}
            replace={tiroir.ouvert}
            onClick={(e) => tiroir.suivre(e, item.href!)}
            data-nav={item.key}
            // L'entrée qu'entoure un lien d'écran du CSM (`objet:ecran:<clé>`, essai 371) : sa clé est celle de la carte.
            data-testid={TESTID_CSM.entreeDuMenu(item.key)}
            className={niveau === 1 ? itemCls(active === item.key) : subCls(active === item.key)}
          >
            {item.icone && <Icone nom={item.icone} taille="nav" />}
            {item.label}
            {item.badge !== undefined && item.badge > 0 && (
              <span
                data-testid={`nav-badge-${item.key}`}
                // `ml-auto` : la pastille se colle à droite de l'entrée, elle ne pousse jamais le libellé.
                className="ml-auto min-w-[20px] rounded-full bg-danger px-1.5 py-0.5 text-center text-xs font-semibold leading-none tabular-nums text-white"
                aria-label={t(`${item.badge} conversation(s) non lue(s)`, `${item.badge} unread conversation(s)`)}
              >
                {item.badge > 99 ? '99+' : item.badge}
              </span>
            )}
          </Link>
        ),
      )}
    </div>
  );

  // La barre a DEUX listes (le corps, et le bloc collé en bas). Un seul rendu pour les deux, pour qu'un
  // changement de style de nav n'ait pas à être fait deux fois.
  const renderNav = (items: NavEntree[]) => <nav>{listeNav(items, 1)}</nav>;

  /**
   * Les trois onglets et leur point d'entrée.
   *
   * ⚠️ La destination du Performance Lab est passée de `/dashboard` à `/performance` le 2026-09-08, quand
   * le lot F a donné son premier contenu à la page de synthèse. C'était le plan écrit du lot A, qui avait
   * refusé de créer l'adresse tant qu'elle n'aurait rien à montrer. `/dashboard` n'a pas bougé et reste la
   * première entrée du bloc Quantitatif.
   */
  // La destination du Performance Lab suit l'offre (lot 6) : la première entrée qu'elle ouvre, la Synthèse en Entreprise,
  // le Quantitatif en Pro. Aucune en Base : l'onglet est grisé et mène à l'offre.
  const destinationPerf = premiereDestination(navPourOffre(NAV_PERF, ouvertes));
  const ONGLETS_UI: Array<{ cle: Onglet; label: string; href: string; badge?: number; verrouille?: FonctionOffre }> = [
    { cle: 'console', label: t('Console', 'Console'), href: '/accueil' },
    /**
     * 🔴 LA PASTILLE DE NON-LUS SUIT L'INBOX ICI, et l'oublier était une régression que l'E2E a attrapée.
     * Elle vivait sur l'entrée « Inbox » de la barre latérale ; l'Inbox étant devenue un ONGLET, cette
     * entrée n'existe plus dans aucun menu, et la pastille avait disparu avec elle.
     *
     * ⚠️ Elle y gagne au passage : elle est désormais visible depuis les TROIS onglets, alors qu'elle ne
     * l'était que dans la barre. Un opérateur qui lit ses chiffres dans le Performance Lab voit qu'on lui
     * écrit, ce qui n'était pas le cas avant.
     */
    fonctionOuverte('inbox')
      ? { cle: 'inbox', label: t('Inbox', 'Inbox'), href: '/inbox', badge: unread }
      : { cle: 'inbox', label: t('Inbox', 'Inbox'), href: '/offre?fonction=inbox', verrouille: 'inbox' },
    destinationPerf
      ? { cle: 'perf', label: t('Performance Lab', 'Performance Lab'), href: destinationPerf }
      : { cle: 'perf', label: t('Performance Lab', 'Performance Lab'), href: '/offre?fonction=statistiques', verrouille: 'statistiques' },
  ];
  /**
   * 🔴 ON NE MONTRE QU'UNE PORTE QU'ON PEUT OUVRIR. Un compte `agent` n'a que l'inbox : lui montrer trois
   * onglets dont deux le renverraient aussitôt serait pire que la barre unique d'avant.
   *
   * ⚠️ UN `manager` GARDE LA CONSOLE, parce que c'est par elle qu'on atteint le centre de Sécurité (le menu
   * y vit, en bas de la colonne). Sa barre latérale, elle, est filtrée par `navPourRole` : il n'y verra que
   * ce qu'il peut ouvrir, jamais une liste de dossiers fermés.
   */
  const ongletsVisibles = ONGLETS_UI.filter((o) =>
    // ⚠️ DÉRIVÉ DE L'ARBRE, pas d'une correspondance onglet -> écran écrite à la main : un onglet se montre
    // quand il MÈNE quelque part pour ce rôle. L'inbox n'a pas d'arbre (son écran porte son propre menu),
    // elle est donc nommée à part, et c'est le seul cas particulier.
    o.cle === 'inbox' || navPourRole(ARBRES[o.cle], session.role).length > 0);

  /**
   * L'onglet Inbox n'a PAS de menu de navigation : son écran porte son propre menu de dossiers (lot B).
   * Une colonne vide y prendrait 15 rem de large pour ne rien montrer.
   */
  const avecBarreLaterale = onglet !== 'inbox';

  /**
   * 🔴 AU TÉLÉPHONE, L'ENTÊTE NE MONTRE QUE L'INBOX (Julien, 2026-12-23) : Console et Performance Lab passent en tête du
   * tiroir. Le bouton du menu est donc là sur l'Inbox aussi, sauf pour qui n'a que l'Inbox : son tiroir serait vide.
   */
  const avecTiroir = avecBarreLaterale || ongletsVisibles.length > 1;

  /** Le libellé d'une section, son cadenas et sa pastille : le même dans l'entête et dans le tiroir. */
  const contenuOnglet = (o: (typeof ONGLETS_UI)[number], testBadge: string) => (
    <>
      {o.label}
      {o.verrouille && <Icone nom="cadenas" taille="petite" className="ml-1.5 inline" />}
      {o.badge !== undefined && o.badge > 0 && (
        <span
          data-testid={testBadge}
          // `ml-1.5` et non `ml-auto` : dans un onglet, la pastille se colle au libellé. `ml-auto`
          // la pousserait au bout d'une largeur que l'onglet n'a pas.
          className="ml-1.5 inline-block min-w-[20px] rounded-full bg-danger px-1.5 py-0.5 text-center text-xs font-semibold leading-none tabular-nums text-white"
          aria-label={t(`${o.badge} conversation(s) non lue(s)`, `${o.badge} unread conversation(s)`)}
        >
          {o.badge > 99 ? '99+' : o.badge}
        </span>
      )}
    </>
  );

  /**
   * 🔴 L'ÉCRAN D'UNE FONCTION FERMÉE N'EST PAS MONTÉ (lot 6) : on y arrive par un favori, un lien partagé ou le menu grisé,
   * et chacun de ses appels prendrait un 402. L'encart de l'offre le remplace. Tant que l'offre n'est pas lue, un écran
   * PAYANT attend (un instant, la lecture est gardée une minute) ; un écran ouvert à toutes les offres s'affiche tout de
   * suite.
   */
  const fonctionDeCettePage = fonction ?? fonctionDeLaPage([...ARBRES.console, ...ARBRES.inbox, ...ARBRES.perf], active, liveChat);
  const pageEnAttente = fonctionDeCettePage !== null && vueOffre === undefined;
  const pageFermee = fonctionDeCettePage !== null && vueOffre ? !vueOffre.fonctions.has(fonctionDeCettePage) : false;

  const SidebarInner = (
    // Colonne pleine hauteur : c'est elle qui permet au bloc bas de descendre. Le `flex-1` du corps ci-dessous
    // ne pousse rien tant que la colonne n'occupe pas vraiment la hauteur disponible.
    <div className="flex h-full flex-col pt-3">
      {/* ⚠️ Le logo a quitté cette colonne le 2026-09-08 : il vit dans l'entête, à gauche des onglets, parce
          que l'entête est désormais PLEINE LARGEUR et surplombe la colonne. L'avoir aux deux endroits
          l'aurait affiché deux fois sur la même page. */}
      {/* flex-1 pousse le bloc bas vers le bas ; overflow-y-auto fait scroller le CORPS de la nav sur un écran
          court, au lieu de faire déborder la colonne et de rendre le bloc bas inatteignable. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2">{renderNav(nav)}</div>
      {/* Le bloc bas appartient à la CONSOLE : le montrer sous le menu du Performance Lab y rangerait une
          entrée qui n'est pas de cet onglet.
          🔴 LA CONDITION PORTAIT `session.role === 'admin'`, UN SECOND CONTRÔLE DE RÔLE ÉCRIT EN DUR, et
          c'est exactement le motif « une capacité câblée sur deux consommateurs sur trois » : ouvrir les
          écrans de conformité aux managers a filtré `navBas` sans rien montrer, parce que ce bloc restait
          fermé. Il se décide désormais sur le CONTENU (`navBas.length`), donc un rôle qui n'a rien à voir
          ici ne voit pas un séparateur vide, et un rôle qui a quelque chose le voit, sans nouvelle règle. */}
      {onglet === 'console' && navBas.length > 0 && (
        <div data-testid="nav-bas" className="border-t border-ink-100 px-2 py-3">
          {/* Au-dessus de Paramètres (demande de Julien, 2026-11-19), et pour les seuls admins : seul un admin peut
              autoriser la connexion OAuth qu'elle explique. Une fenêtre, pas une page : ce n'est pas une entrée de `nav.ts`. */}
          {session.role === 'admin' && <UtiliserAvecIA />}
          {renderNav(navBas)}
        </div>
      )}
    </div>
  );

  return (
    /**
     * 🔴 L'ENTÊTE EST SORTIE DE LA COLONNE DE DROITE (2026-09-08). Elle vivait à l'intérieur, donc À DROITE
     * de la barre latérale ; les onglets y auraient eu l'air de faire partie du contenu, alors qu'ils
     * CHANGENT le menu. Ils surplombent donc les deux.
     *
     * ⚠️ `h-14` sur l'entête n'est pas décoratif : la colonne latérale est collante et haute d'un écran.
     * Sous une entête de hauteur inconnue elle dépasserait par le bas, et son bloc bas (Developers)
     * deviendrait inatteignable. D'où `top-14` et `h-[calc(100vh-3.5rem)]` juste en dessous : les trois
     * valeurs doivent rester d'accord, 3.5rem ÉTANT h-14.
     */
    <div className={`flex flex-col bg-surface-subtle ${fullBleed ? 'min-h-screen lg:h-screen lg:overflow-hidden' : 'min-h-screen'}`}>
      {/* À côté du CSM ouvert, l'entête passe au-dessus de son volet (`z-40`) : sinon ses menus (Aide, langue, compte)
          s'ouvriraient derrière lui sous 1280 px. Pas au-dessus du tiroir du téléphone, qui couvre l'entête. */}
      <header className={`sticky top-0 ${panneauCsm && !tiroir.ouvert ? 'z-[41]' : 'z-30'} flex h-14 shrink-0 items-center border-b border-ink-200 bg-white`}>
        {/**
          * 🔴 LA ZONE DE GAUCHE FAIT EXACTEMENT LA LARGEUR DE LA COLONNE LATÉRALE (`w-60`, soit 240 px), ET
          * C'EST CE QUI ALIGNE LES ONGLETS SUR SA FIN (2026-09-17, Julien : « console doit demarrer au
          * niveau de la fin de la colonne de la sidebar, ça doit être aligné sinon c'est pas beau »). Le
          * séparateur qui ferme cette zone tombe alors sur le `border-r` de la colonne : les deux traits
          * n'en font plus qu'un, du haut de l'écran jusqu'en bas.
          *
          * 🔴 ET ELLE GARDE SA LARGEUR SUR L'ONGLET INBOX, QUI N'A POURTANT AUCUNE COLONNE. C'est la moitié
          * de l'intérêt d'un alignement : un repère qui SAUTE en changeant d'onglet est pire qu'un repère
          * décalé. La zone ne se règle donc pas sur `avecBarreLaterale`.
          *
          * ⚠️ `lg:` ET PAS UNE LARGEUR FIXE : en dessous de ce point de rupture la colonne est un tiroir et
          * n'occupe aucune place, donc réserver 240 px pousserait les onglets hors de l'écran sur un
          * téléphone. Les trois valeurs `w-60` (ici et sur l'`aside`) doivent rester d'accord, comme
          * `h-14` / `top-14` / `3.5rem` juste au-dessus.
          *
          * ⚠️ LA COLONNE DES DOSSIERS DE L'INBOX S'ALIGNE AUSSI SUR CE TRAIT (2026-09-25) : elle lit `spacing.60` et
          * `spacing.px` dans le thème (`app/inbox/page.tsx`). Changer cette largeur ici, c'est la changer là-bas ;
          * `inbox-dossiers.spec.ts` mesure les deux.
          */}
        {/* Au téléphone, des marges et un logo plus serrés rendent aux onglets la place que prennent « Aide » et la planète
            (relecture du 2026-12-22 : « Console » était coupé à 390 px). */}
        <div className="flex h-full shrink-0 items-center gap-1 px-2 sm:gap-2 sm:px-4 lg:w-60">
          {avecTiroir && (
            <button className="rounded-controle p-1.5 text-ink-500 hover:bg-ink-100 lg:hidden" onClick={tiroir.ouvrir} aria-label={t('Ouvrir le menu', 'Open menu')}>
              <Icone nom="menu" taille="grande" />
            </button>
          )}
          <Link href={session.role === 'admin' ? '/accueil' : '/inbox'} className="flex min-w-0 shrink items-center gap-2" title={t('Accueil', 'Home')}>
            <Logo className="h-5 w-auto shrink-0 sm:hidden" />
            <LogoComplet className="hidden h-5 w-auto shrink-0 sm:block" nomCls="hidden sm:block" />
          </Link>
        </div>
        {/**
          * ⚠️ LES ONGLETS SE TIENNENT À DISTANCE DU LOGO, ET ILS NE LUI RESSEMBLENT PAS (2026-09-08, Julien :
          * « la police n'est pas assez différenciante et c'est positionné beaucoup trop proche du logo »).
          * Le séparateur vertical les détache de la marque, et c'est lui qui porte la distinction.
          *
          * ⚠️ LA CASSE HAUTE ET L'INTERLETTRAGE ONT ÉTÉ RETIRÉS LE 2026-09-25 (passe « anti-slop » de la
          * console) : des majuscules espacées pour structurer sont un marqueur d'interface générée. L'onglet se
          * distingue désormais de « Messaging Me » par sa graisse (medium contre semi-bold), sa couleur (gris
          * secondaire, la marque est en encre) et la pastille de l'onglet actif, sans changer de famille.
          */}
        {/* ⚠️ `ml-4 lg:ml-0` : à partir de `lg`, la zone de gauche porte sa largeur et le séparateur DOIT
            tomber pile sur les 240 px, donc aucune marge. En dessous, cette largeur n'existe pas et une
            marge nulle collerait le trait au mot « Messaging Me » : c'est précisément le reproche de Julien
            du 2026-09-08 (« positionné beaucoup trop proche du logo »), qu'on réintroduirait sur toute la
            plage tablette sans le voir depuis un grand écran. */}
        <span aria-hidden="true" data-testid="entete-separateur" className="ml-4 hidden h-6 w-px shrink-0 bg-ink-200 sm:block lg:ml-0" />
        {/* `min-w-0 flex-1` : sur un téléphone, les onglets défilent DANS leur zone au lieu de pousser le menu de
            compte hors de l'écran (mesuré le 2026-09-25 : « Performance Lab » passait sous l'avatar). */}
        <nav aria-label={t('Sections', 'Sections')} className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto sm:ml-2" data-testid="onglets">
          {ongletsVisibles.map((o) => (
            <Link
              key={o.cle}
              href={o.href}
              data-testid={`onglet-${o.cle}`}
              data-verrouille={o.verrouille ? 'oui' : undefined}
              title={o.verrouille ? raisonVerrou(o.verrouille) : undefined}
              aria-current={onglet === o.cle ? 'page' : undefined}
              className={`whitespace-nowrap rounded-controle px-2 py-1.5 text-sm font-medium transition-colors duration-150 sm:px-3 ${o.cle === 'inbox' ? '' : 'max-lg:hidden'} ${
                onglet === o.cle
                  ? 'bg-brand-50 text-brand-700'
                  : o.verrouille ? 'text-ink-400 hover:bg-ink-100' : 'text-ink-500 hover:bg-ink-100 hover:text-ink-900'
              }`}
            >
              {contenuOnglet(o, `nav-badge-${o.cle}`)}
            </Link>
          ))}
        </nav>
        {/* `pr-4` rend au menu de compte la marge que l'entête a perdue : le `px-4` est descendu dans la
            zone de gauche, qui porte désormais une largeur propre. Sans lui, l'avatar colle au bord. */}
        <div className="ml-auto flex shrink-0 items-center gap-1 pr-2 sm:pr-4">
          <MenuAide ecran={active} csm={csmPossible ? csmOuvert : null} onCsm={() => basculerCsm(!csmOuvert)}
            onQuestion={aideDansEntete ? () => setBulleOuverte(true) : null} />
          {/* La langue de l'interface, mémorisée par navigateur (juste à gauche du menu de compte : demande de Julien,
              2026-12-23). Le serveur la retient aussi pour les e-mails du produit : sur ce geste seulement, sans attendre
              ni rien dire s'il échoue. Pas en observation : cette session n'a pas d'identité à elle. */}
          <LocaleToggle onChoisir={(l) => { if (!session.observation) void ecrirePreferencesEmails(session.tenantId, { langue: l }).catch(() => {}); }} />
          <AccountMenu session={session} onLogout={logout} />
        </div>
      </header>

      <div className={`lg:flex ${fullBleed ? 'min-h-0 flex-1' : 'flex-1'}`}>
      {/* Sidebar desktop */}
      {avecBarreLaterale && (
        <aside className="menu-marque hidden w-60 shrink-0 border-r border-ink-200 bg-white lg:block">
          {/* Hauteur réelle (et pas seulement collante) : sans elle, la colonne flex ne s'étire pas et le
              bloc bas se colle sous la dernière entrée au lieu de descendre. */}
          <div className="sticky top-14 h-[calc(100vh-3.5rem)]">{SidebarInner}</div>
        </aside>
      )}

      {/* Tiroir du téléphone (z-40, sous les modales z-50) : les sections, puis le menu de celle où l'on est. */}
      {tiroir.ouvert && avecTiroir && (
        <>
          <VoileTiroir onClose={tiroir.fermer} />
          <div data-testid="tiroir-navigation" className="menu-marque fixed inset-y-0 left-0 z-40 flex w-60 flex-col overflow-y-auto border-r border-ink-200 bg-white lg:hidden">
            {ongletsVisibles.length > 1 && (
              <nav aria-label={t('Sections', 'Sections')} className="shrink-0 space-y-0.5 px-2 py-3">
                {ongletsVisibles.map((o) => (
                  <Link
                    key={o.cle}
                    href={o.href}
                    replace
                    onClick={(e) => tiroir.suivre(e, o.href)}
                    data-testid={`tiroir-onglet-${o.cle}`}
                    title={o.verrouille ? raisonVerrou(o.verrouille) : undefined}
                    aria-current={onglet === o.cle ? 'page' : undefined}
                    className={`block rounded-controle px-3 py-2 text-sm font-medium transition-colors duration-150 ${
                      onglet === o.cle ? 'bg-brand-50 text-brand-700' : o.verrouille ? 'text-ink-400 hover:bg-ink-100' : 'text-ink-900 hover:bg-ink-100'
                    }`}
                  >
                    {contenuOnglet(o, `tiroir-badge-${o.cle}`)}
                  </Link>
                ))}
              </nav>
            )}
            {/* Une hauteur plancher : en paysage, les sections et le bloc du bas ne laisseraient rien au menu. Le tiroir défile. */}
            {avecBarreLaterale && <div className="min-h-[28rem] flex-1 border-t border-ink-100">{SidebarInner}</div>}
          </div>
        </>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* La bannière vit ICI, sous le header et hors du `<main>` : le mode pleine largeur y applique `lg:overflow-hidden`, donc
            une bannière posée dedans aurait pu être coupée. */}
        <BandeauSessionExpiree espace={session.tenantId} />
        {/* Un refus de l'offre (402, lot 6) : la phrase du serveur et le chemin vers l'offre.
            🔴 FIXE ET AU-DESSUS DES FENÊTRES (`z-[70]`, les modales sont à `z-[60]`) : la plupart des gestes refusés partent
            d'une fenêtre (ajouter un contact, inviter un membre), et un bandeau dans le flux de la page restait dessous,
            inaccessible tant qu'elle était ouverte (vu par l'e2e de l'offre). */}
        {refusOffre && (
          <div role="alert" className="fixed inset-x-4 top-16 z-[70] mx-auto max-w-liste rounded-carte border border-brand-200 bg-brand-50 px-4 py-2 shadow-lg" data-testid="refus-offre">
            <div className="flex flex-wrap items-center gap-3 text-sm text-brand-700">
              <span data-testid="refus-offre-phrase">
                {/* Chez un marchand, « Passez en Pro » devient son agence : c'est elle qui tient sa formule. */}
                {agenceTenante === null ? phraseSansAdresse(refusOffre.phrase)
                  // L'agence entrée chez son client : c'est elle qui tient sa formule, on ne la renvoie pas à elle-même.
                  : clientOuvert(session.tenantId) !== null ? `${constatDuRefus(refusOffre.phrase)} ${t('Changez sa formule depuis « Mes clients ».', 'Change their plan from “My clients”.')}`
                  : `${constatDuRefus(refusOffre.phrase)} ${t(`Voyez avec ${agenceTenante}.`, `Ask ${agenceTenante}.`)}`}
              </span>
              <Link
                href="/offre"
                data-testid="refus-offre-lien"
                className="ml-auto rounded-controle bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-brand-700"
              >
                {agenceTenante !== null ? t('Voir ma formule', 'See my plan') : t('Voir les offres', 'See plans')}
              </Link>
              <button type="button" onClick={() => setRefusOffre(null)} data-testid="refus-offre-fermer" className="rounded-controle p-1 text-brand-700 hover:bg-brand-100">
                <Icone nom="fermer" taille="petite" titre={t('Fermer', 'Close')} />
              </button>
            </div>
          </div>
        )}
        {/* OBSERVATION d'un espace client depuis l'exploitation. Bandeau PERMANENT et non un simple badge :
            sans lui on oublie qu'on regarde chez quelqu'un d'autre, et on prend ses chiffres pour les siens.
            La lecture seule est imposée par le SERVEUR ; ce bandeau ne protège rien, il informe. */}
        {session.observation && (
          <div className="shrink-0 border-b border-alerte-300 bg-alerte-50 px-4 py-2 sm:px-6" data-testid="bandeau-observation">
            <div className="mx-auto flex w-full max-w-liste flex-wrap items-center gap-3 text-sm text-alerte-900">
              <span>
                {t(
                  `Observation de l’espace « ${session.observation} ». Vous voyez ce que ce client voit. Aucune modification n’est possible.`,
                  `Observing the "${session.observation}" workspace. You see what this customer sees. No change is possible.`,
                )}
              </span>
              <button
                type="button"
                onClick={logout}
                data-testid="quitter-observation"
                className="ml-auto rounded-controle bg-alerte-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-alerte-800"
              >
                {t('Quitter l’observation', 'Leave observation')}
              </button>
            </div>
          </div>
        )}
        <BandeauAgence session={session} vue={vueOffre} />
        {/* L'abonnement du numéro fourni (lot 4) : en retard, suspendu ou fin prévue, sur toutes les pages, pour tous les
            membres (la suspension coupe aussi les réponses de l'Inbox). */}
        <ZoneLangue><BandeauAbonnement tenantId={session.tenantId} admin={session.role === 'admin'} /></ZoneLangue>
        {/* L'essai gratuit sans carte (2026-12-17) : sa fin et où payer, sur toutes les pages, l'offre déjà lue. */}
        <ZoneLangue>
          <BandeauEssai vue={vueOffre} admin={session.role === 'admin'}
            pageFermee={pageFermee && fonctionDeCettePage !== null && essaiTerminePour(vueOffre, fonctionDeCettePage) !== null} />
        </ZoneLangue>
        {/* La conversion (Crédit WhatsApp, lot C) : un administrateur d'un Pro ou d'un Business qui a l'onglet Crédit
            WhatsApp (l'option en vente, ou une ligne), l'offre déjà lue : hors vente, aucune lecture de plus (jaune 8). */}
        {session.role === 'admin' && (vueOffre?.offre === 'pro' || vueOffre?.offre === 'business') && vueOffre.ongletCreditWhatsapp
          && agenceTenante === null && <BandeauLigneCredit tenantId={session.tenantId} />}
        <main key={versionContenu} className={fullBleed ? 'w-full flex-1 lg:flex lg:min-h-0 lg:flex-col' : `mx-auto w-full ${pleineLargeur ? '' : 'max-w-liste '}flex-1 px-4 py-8 sm:px-6`}>
          <ZoneLangue>
          {/* La page fermée : après un essai sans carte terminé, l'écran qui le dit et fait payer (2026-12-18) ; sinon le
              verrou ordinaire. */}
          {pageEnAttente ? null : pageFermee && vueOffre && fonctionDeCettePage
            ? (essaiTerminePour(vueOffre, fonctionDeCettePage)
              ? <EssaiTermine tenantId={session.tenantId} vue={vueOffre} admin={session.role === 'admin'} />
              : <EncartOffre fonction={fonctionDeCettePage} vue={vueOffre} tenantId={session.tenantId} />)
            : <CsmOuvrable.Provider value={csmPossible}>{children(session)}</CsmOuvrable.Provider>}
          </ZoneLangue>
        </main>
      </div>
      {/* 🔴 LE PANNEAU DU CSM, UNE SEULE INSTANCE : au-delà de 1280 px une colonne collante à droite (l'écran se resserre),
          de 1024 à 1280 px un volet de la même largeur posé sur le bord droit (resserrer laisserait 400 px à la page, barre
          latérale comprise : relecture de la 4.3), en dessous une feuille pleine largeur sous l'entête. Deux instances (une
          par largeur) mèneraient deux fois la boucle des pas. `top-14`, `h-[calc(100vh-3.5rem)]` et `h-14` de l'entête
          restent d'accord. */}
      {panneauCsm && (
        <aside
          data-testid="colonne-csm"
          // Une fenêtre ouverte par le CSM (`Modale`, `aCoteDuPanneau`, la marque sur `body`) : la colonne passe AU-DESSUS de son
          // voile (`z-[60]`), dès 1024 px ; au téléphone, la feuille du panneau couvrirait la fenêtre.
          className="fixed bottom-0 right-0 top-14 z-40 w-full border-l border-ink-200 bg-white shadow-mm-lg lg:w-96 xl:sticky xl:bottom-auto xl:right-auto xl:z-auto xl:h-[calc(100vh-3.5rem)] xl:shrink-0 xl:self-start xl:shadow-none lg:[body[data-fenetre-du-csm]_&]:z-[65]"
        >
          <PanneauCsm tenantId={session.tenantId} ecranCle={active} amorce={amorceCsm} onFermer={() => basculerCsm(false)} />
        </aside>
      )}
      </div>
      {/* 🔴 POSÉ UNE SEULE FOIS, ICI. Le bouton d'aide doit être sur les 36 écrans authentifiés ; le mettre
          page par page serait 36 occasions de l'oublier, et le 37e écran ne l'aurait pas. Il n'apparaît pas
          sur les écrans de connexion, qui ne passent pas par cette coquille et où il n'aurait rien à dire.
          `active` est la clé de nav de la page : c'est ce qui rend l'aide contextuelle sans rien demander. */}
      {/* Sur l'Inbox et à côté du CSM, sans bouton rond (`aideDansEntete`) : en bas à droite, il couvrait « Envoyer ». */}
      <BoutonAide tenantId={session.tenantId} ecranCourant={active} role={session.role} bienDemarrer={bienDemarrerOuvert} dansEntete={aideDansEntete}
        ouvert={bulleOuverte} setOuvert={setBulleOuverte} />
      {/* L'accueil d'un nouveau membre : jamais en Free (sans console) ni pour une session d'observation. */}
      {bienvenue && bienDemarrerOuvert && (
        <ZoneLangue partout>
          <AccueilBienvenue tenantId={session.tenantId} admin={session.role === 'admin'} fonctionOuverte={fonctionOuverte}
            onFermer={() => { bienvenueFermeeIci = true; setBienvenue(false); }} />
        </ZoneLangue>
      )}
      {visite && <VisiteConsole onFin={() => setVisite(false)} />}
      {/* La carte qui accompagne un parcours (plan 2026-11-24-guide-demarrage, lot 3) : ses écrans sont d'administrateur.
          Masquée tant que le panneau du CSM est ouvert : elle se pose en haut à droite, sur lui ; son parcours, gardé dans
          l'onglet, reprend à la fermeture du panneau. */}
      {bienDemarrerOuvert && session.role === 'admin' && !panneauCsm && <GuideCompagnon />}
    </div>
  );
}
