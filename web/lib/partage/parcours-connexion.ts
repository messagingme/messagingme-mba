/**
 * LE PARCOURS DE CONNEXION DU NUMÉRO, ÉTAPE PAR ÉTAPE (plan `docs/superpowers/plans/2026-12-15-parcours-connexion-disseque.md`,
 * lot 2). Le journal de l'espace en garde chaque étape ; la page de connexion (console ou lien de Claude Code) signale les
 * siennes, le serveur écrit les autres, et l'onglet « Connexions » de `/ops` les relit en frise. Écrit ici une fois : la
 * route qui reçoit les étapes de la page, la page qui les envoie, le lecteur de `/ops` et son écran parlent des mêmes.
 */

/**
 * Ce que la page de connexion signale (`POST /embedded-signup/etape`), une liste FERMÉE : une étape inconnue est refusée.
 * - `page_ouverte` : la zone de connexion s'est montrée sans numéro relié (`useSignalerPageOuverte`), fenêtre ouverte ou
 *   pas : sans elle, un client venu jusqu'à la page sans ouvrir la fenêtre n'apparaissait nulle part (AITZKA, 2026-12-15).
 * - `fenetre_ouverte` : le client a ouvert la fenêtre de Meta ; `reprise` après « Reprendre la connexion ».
 * - `fenetre_annulee` : Meta a annoncé la fermeture sans erreur ; `ecran`, celui où elle l'a été (`current_step`).
 * - `fenetre_erreur` : Meta a fermé sur une erreur qu'elle a nommée (`error_id`).
 * - `fenetre_quittee` : la page s'est déchargée (`pagehide`) pendant qu'une fenêtre de Meta était ouverte, avant tout
 *   retour : sans elle, une fenêtre abandonnée ne laissait aucune trace (yn00xf, 2026-12-17). Envoyée en `keepalive`.
 * - `fenetre_non_ouverte` : la fenêtre n'a pas pu s'ouvrir (2026-12-21, nbgpp1 sous Firefox) ; `cause`, le SDK de Facebook
 *   refusé ou absent (`CAUSES_NON_OUVERTE`). Elle clôt la fenêtre signalée juste avant : sans elle, la réouverture suivante
 *   se lisait « restée sans issue ».
 * - `page_retrouvee` : la page est redevenue visible après un départ chez Meta par redirection (2026-12-29). Sur Android, Meta
 *   s'ouvre hors de l'onglet, et WhatsApp renvoie vers notre page après le code, avant la fin : c'est le chemin normal, pas un
 *   échec. Le serveur ne l'écrit que si la fenêtre n'a encore rien rendu ; l'attente de l'IA la dit.
 * La fenêtre revenue sans retour garde sa propre route (`/embedded-signup/contact-perdu`), qui alerte aussi Julien.
 */
/**
 * ⚠️ Pas de « fenêtre bloquée » : `peutEtreBloquee` vaut vrai dès que la fenêtre reste ouverte cinq secondes, donc à
 * presque chaque connexion réussie (relecture du lot 2). Un bloqueur ne se mesure pas d'ici.
 */
export const ETAPES_PAGE = [
  'page_ouverte', 'fenetre_ouverte', 'fenetre_annulee', 'fenetre_erreur', 'fenetre_quittee', 'fenetre_non_ouverte', 'page_retrouvee',
] as const;

/**
 * Ce que la console et la page du lien lisent au retour de Meta après un départ par redirection (`?connexion=`, téléphone,
 * 2026-12-21), une liste fermée : la route de retour (`src/http/embedded-signup-retour.ts`) n'écrit qu'elles, les deux pages
 * les disent toutes (leur table, `web/lib/retour-meta.ts`, est typée sur cette liste).
 */
export const ISSUES_RETOUR = ['ok', 'a_activer', 'sans_numero', 'annulee', 'echec', 'lien_invalide'] as const;
export type IssueRetour = (typeof ISSUES_RETOUR)[number];

/**
 * Les issues après lesquelles la page du lien peut repartir chez Meta avec l'état signé du départ, que la route de retour lui
 * rend : revenue dans une autre page que celle d'où elle est partie, elle n'a plus son jeton (Android, 2026-12-29).
 */
export const ISSUES_REPRENABLES: readonly string[] = ['sans_numero', 'annulee', 'echec'] satisfies IssueRetour[];

/** Pourquoi la fenêtre de Meta ne s'est pas ouverte : le SDK refusé, chargé sans `FB`, ou autre chose (liste fermée). */
export const CAUSES_NON_OUVERTE = ['sdk_bloque', 'sdk_absent', 'autre'] as const;
export type CauseNonOuverte = (typeof CAUSES_NON_OUVERTE)[number];

/** Un écran de la fenêtre de Meta (`current_step`) : la forme de ses noms, rien d'autre ne passe. */
export const ECRAN_META = /^[A-Z_]{1,40}$/;
/** Un code d'erreur de Meta (`error_id`) : des chiffres. */
export const CODE_ERREUR_META = /^\d{1,12}$/;

export type SignalEtape =
  | { etape: 'page_ouverte' }
  | { etape: 'fenetre_ouverte'; reprise: boolean; coexistence: boolean; parLaLigne: boolean; redirection?: boolean }
  | { etape: 'fenetre_annulee'; ecran?: string }
  | { etape: 'fenetre_erreur'; code: string }
  | { etape: 'fenetre_quittee' }
  | { etape: 'fenetre_non_ouverte'; cause: CauseNonOuverte }
  | { etape: 'page_retrouvee' };

/**
 * Les outils de Claude qui font partie du parcours : leur trace est `mcp.ecriture`, l'outil en cible. L'attente
 * (`watch_whatsapp_connection`) s'écrit à chaque appel ; la frise regroupe les appels qui se suivent.
 */
export const OUTILS_PARCOURS = ['start_whatsapp_connection', 'watch_whatsapp_connection', 'request_number_code', 'activate_number'] as const;

/** Les actions du journal qui composent le parcours. Un échec compte dans le bilan d'un espace. */
export const ACTIONS_PARCOURS = [
  'numero.page_ouverte', 'numero.fenetre_ouverte', 'numero.fenetre_annulee', 'numero.fenetre_erreur', 'numero.fenetre_quittee',
  'numero.contact_perdu', 'numero.fenetre_sans_issue', 'numero.fenetre_non_ouverte', 'numero.fini_chez_meta',
  'numero.page_retrouvee', 'numero.connexion_echouee', 'compte.relie_sans_numero', 'numero.connecte', 'numero.active',
  // Le client a écrit au support pendant sa connexion (« Écrivez-nous », lot 4 du tunnel) : la frise le montre.
  'numero.support_ecrit',
  // La sortie du numéro (2026-12-29, na6q6t : relié puis déconnecté en vingt minutes, l'onglet le disait encore connecté).
  'numero.deconnecte',
] as const;
/** Un échec : la page quittée pendant la fenêtre en est un, comme le contact perdu (le code n'a plus où arriver, 2026-12-17). */
export const ACTIONS_ECHEC = [
  'numero.fenetre_erreur', 'numero.contact_perdu', 'numero.fenetre_quittee', 'numero.fenetre_sans_issue', 'numero.connexion_echouee',
  'numero.fenetre_non_ouverte',
] as const;

/**
 * LES ÉTAPES QUI DISENT CE QU'EST DEVENUE UNE FENÊTRE DE META (2026-12-21, l'espace azw1y0), et son ouverture : sans
 * `page_ouverte`, qui ne dit rien de la fenêtre. Quand la dernière d'entre elles est encore une ouverture, la fenêtre n'a
 * rien rendu : le serveur l'écrit à la réouverture (`numero.fenetre_sans_issue`), la frise le déduit passé
 * `SANS_REPONSE_APRES_MS`. L'annonce de Meta (`numero.fini_chez_meta`) en est une : la fenêtre a abouti chez Meta, elle n'est
 * ni « sans issue » ni « sans réponse ». La page retrouvée (`numero.page_retrouvee`) aussi : on sait où est la personne, et sa
 * reprise n'alerte pas Julien.
 */
export const ETAPES_FENETRE = [
  'numero.fenetre_ouverte', 'numero.fenetre_annulee', 'numero.fenetre_erreur', 'numero.fenetre_quittee', 'numero.contact_perdu',
  'numero.fenetre_sans_issue', 'numero.connexion_echouee', 'compte.relie_sans_numero', 'numero.connecte',
  'numero.fenetre_non_ouverte', 'numero.fini_chez_meta', 'numero.page_retrouvee',
] as const;

/**
 * CE QUI DIT, SANS ATTENDRE, QUE LA CONNEXION N'A PAS ABOUTI : l'aide part alors en quelques minutes (Julien, 2026-12-23). Le
 * reste attend : une fenêtre ouverte peut aboutir, 🔴 une page quittée aussi (sur un téléphone, la fenêtre de Meta continue dans
 * un autre onglet : 3 sur 7 ont abouti dans le quart d'heure), et un compte relié sans numéro reçoit peut-être le numéro fourni.
 */
export const ECHECS_DITS = [
  'numero.contact_perdu', 'numero.fenetre_annulee', 'numero.fenetre_erreur', 'numero.fenetre_non_ouverte', 'numero.connexion_echouee',
] as const;

/**
 * L'ENTRÉE PAR UN OUTIL D'IA (2026-12-24, l'espace q385vs) : un espace né sur la page d'autorisation d'un client MCP (Claude
 * Code, Codex, ChatGPT, une plateforme tierce ; `tenants.origine`) n'a pas forcément commencé son numéro, et n'apparaissait
 * nulle part dans l'onglet. Sa naissance est une étape, que le lecteur tire de `tenants` : le journal ne l'écrit pas.
 */
export const NE_D_UN_OUTIL = 'espace.ne_d_un_outil';
/** L'outil autorisé dans l'espace : une étape de la frise seulement, son nom au détail (`client`). */
export const OUTIL_AUTORISE = 'oauth.autorise';

/** Une fenêtre ouverte sans rien après depuis ce délai se lit « restée sans réponse » dans la frise de `/ops`. */
export const SANS_REPONSE_APRES_MS = 30 * 60_000;

/**
 * META COUPE SA FENÊTRE AU BOUT D'UNE HEURE (2026-12-22) : quatre fenêtres abandonnées se sont finies à 3 600 s plus 4 à
 * 8 s, annoncées par Meta comme une fermeture, ou perdues. La frise disait « fermée » d'un client qui n'avait rien fait.
 */
export const COUPURE_META_MS = 60 * 60_000;
const TOLERANCE_COUPURE_MS = 60_000;

/** Ce que la frise ajoute à la fin d'une fenêtre de Meta : sa durée, et si Meta l'a coupée ; ou un ancien onglet qui se ferme. */
export type FinDeFenetre = { minutes: number; coupee: boolean } | 'ancien_onglet';

const FINS = new Set(['numero.fenetre_annulee', 'numero.fenetre_erreur', 'numero.fenetre_quittee', 'numero.contact_perdu', 'numero.connecte']);

/**
 * La fin de chaque fenêtre, étape par étape (`undefined` : rien à dire). Une page quittée SANS fenêtre en cours, ou depuis
 * un autre appareil que celle en cours, est un ancien onglet qui se ferme : vécu le 2026-12-22, un téléphone laissé ouvert
 * passait pour un essai de plus, une demi-heure après le dernier. Fonction pure, lue par l'écran de `/ops`.
 */
export function finsDeFenetre(etapes: readonly Pick<EtapeParcours, 'at' | 'action' | 'appareil'>[]): Array<FinDeFenetre | undefined> {
  let ouverte: Pick<EtapeParcours, 'at' | 'appareil'> | null = null;
  return etapes.map((e) => {
    if (e.action === 'numero.fenetre_ouverte') { ouverte = e; return undefined; }
    // L'annonce de Meta et la page retrouvée arrivent pendant la fenêtre, avant sa fin : elles ne la closent pas, sinon la
    // connexion perdrait sa durée.
    if (e.action === 'numero.fini_chez_meta' || e.action === 'numero.page_retrouvee') return undefined;
    if (!FINS.has(e.action)) {
      // Les autres étapes de fenêtre la closent sans durée à dire : « sans issue » s'écrit à la réouverture suivante, et un
      // échec côté serveur suit la fenêtre, il ne la mesure pas.
      if ((ETAPES_FENETRE as readonly string[]).includes(e.action)) ouverte = null;
      return undefined;
    }
    const enCours: Pick<EtapeParcours, 'at' | 'appareil'> | null = ouverte;
    if (e.action === 'numero.fenetre_quittee' && (enCours === null || enCours.appareil !== e.appareil)) return 'ancien_onglet';
    if (enCours === null) return undefined;
    ouverte = null;
    const duree = Date.parse(e.at) - Date.parse(enCours.at);
    return {
      minutes: Math.round(duree / 60_000),
      coupee: e.action !== 'numero.connecte' && duree >= COUPURE_META_MS && duree < COUPURE_META_MS + TOLERANCE_COUPURE_MS,
    };
  });
}

/** Par où l'étape est passée : la console (session), le lien de Claude Code, l'outil d'IA lui-même (MCP), ou le serveur seul. */
export type Passage = 'console' | 'lien' | 'claude' | 'autre';

/** Une étape de la frise d'un espace, dans l'ordre du temps. */
export interface EtapeParcours {
  at: string;
  /** L'action du journal, ou `mcp.<outil>` pour un outil de Claude. */
  action: string;
  passage: Passage;
  /** Le détail tel que le journal le garde (sans donnée personnelle par construction). */
  detail: Record<string, unknown>;
  /** Des appels qui se suivent du même outil d'attente, regroupés : leur nombre, et l'heure du dernier. */
  repetitions?: number;
  jusqua?: string;
  /** L'appareil et le navigateur de l'étape (`appareilDe`), absent quand le journal ne les a pas. */
  appareil?: string;
  /** La dernière fenêtre ouverte, sans rien après depuis `SANS_REPONSE_APRES_MS` (déduit à la lecture). */
  sansReponse?: true;
}

/** Un espace qui, dans la fenêtre lue, a commencé à connecter son numéro ou est né d'un outil d'IA. */
export interface EspaceParcours {
  tenantId: string;
  nom: string;
  debutLe: string;
  dernierLe: string;
  /** La dernière étape, au sens de `EtapeParcours.action`. */
  derniere: string;
  connecteLe: string | null;
  /**
   * Le numéro connecté a quitté l'espace : la date de sa déconnexion, `null` si le journal ne l'a pas (un numéro fourni repris
   * à la fin d'une formule). Absent : l'espace a encore son numéro, n'en a jamais eu, ou l'API est d'avant.
   */
  numeroParti?: { le: string | null };
  echecs: number;
  passages: Passage[];
  /** Né d'un outil d'IA : le premier autorisé, `null` si la personne n'en a autorisé aucun. Absent : né dans la console. */
  outil?: { nom: string | null };
}

/** Les fenêtres de la liste, en jours. */
export const JOURS_PARCOURS = [1, 7, 30] as const;
export type JoursParcours = (typeof JOURS_PARCOURS)[number];
export const estJoursParcours = (n: number): n is JoursParcours => (JOURS_PARCOURS as readonly number[]).includes(n);

/** Le passage d'une ligne du journal : son canal, et la marque du lien de Claude Code (`via`, `src/audit/journal.ts`). */
export function passageDe(canal: string | null, detail: Record<string, unknown>): Passage {
  if (canal === 'mcp') return 'claude';
  if (detail.via === 'lien_claude_code') return 'lien';
  return canal === 'console' ? 'console' : 'autre';
}

/**
 * Les appels de l'attente de Claude, et les ouvertures de la page, qui se suivent sans autre étape entre eux, regroupés en
 * un seul (son nombre et l'heure du dernier) : quarante appels en un quart d'heure, ou dix visites de l'Accueil,
 * noieraient la frise. Les autres étapes restent telles quelles.
 */
const REGROUPEES = new Set(['mcp.watch_whatsapp_connection', 'numero.page_ouverte']);
export function regrouper(etapes: readonly EtapeParcours[]): EtapeParcours[] {
  const sortie: EtapeParcours[] = [];
  for (const e of etapes) {
    const avant = sortie[sortie.length - 1];
    // Jamais par-dessus un changement d'appareil : passer du téléphone à l'ordinateur est justement ce qu'on veut voir.
    if (REGROUPEES.has(e.action) && avant?.action === e.action && avant.appareil === e.appareil) {
      sortie[sortie.length - 1] = { ...avant, repetitions: (avant.repetitions ?? 1) + 1, jusqua: e.at };
      continue;
    }
    sortie.push(e);
  }
  return sortie;
}

/**
 * L'APPAREIL D'UNE ÉTAPE, lu sur l'agent utilisateur que le journal garde (`audit_log.agent_utilisateur`, 2026-12-21) : le
 * système puis le navigateur, en clair (« iPhone · Safari »). ⚠️ « Linux » sur un téléphone est fréquent : Chrome sur
 * Android en « version pour ordinateur » s'annonce « X11; Linux x86_64 », d'où le libellé qui le dit. `null` sans agent.
 */
export function appareilDe(agent: string | null | undefined): string | null {
  if (!agent) return null;
  const systeme = /iPhone/.test(agent) ? 'iPhone'
    : /iPad/.test(agent) ? 'iPad'
      : /Android/.test(agent) ? 'Android'
        : /CrOS/.test(agent) ? 'Chromebook'
          : /Macintosh|Mac OS X/.test(agent) ? 'Mac'
            : /Windows/.test(agent) ? 'Windows'
              : /Linux/.test(agent) ? 'Linux (ou Android en version ordinateur)'
                : 'Appareil inconnu';
  // Le navigateur intégré de Facebook ou d'Instagram d'abord : il s'annonce aussi Chrome ou Safari, et c'est lui qui compte
  // (un client venu d'une publicité y ouvre la fenêtre de Meta).
  const navigateur = /FBAN|FBAV|Instagram/.test(agent) ? 'navigateur de Facebook ou Instagram'
    : /Edg\//.test(agent) ? 'Edge'
    : /SamsungBrowser\//.test(agent) ? 'Samsung Internet'
      : /OPR\/|Opera/.test(agent) ? 'Opera'
        : /Firefox\/|FxiOS\//.test(agent) ? 'Firefox'
          : /CriOS\/|Chrome\//.test(agent) ? 'Chrome'
            : /Safari\//.test(agent) ? 'Safari'
              : null;
  return navigateur === null ? systeme : `${systeme} · ${navigateur}`;
}
