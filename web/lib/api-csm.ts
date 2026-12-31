import { request } from './http';
import type { ResultatTest } from './api-agent-requetes';
import { corpsDuTunnel, type EtapeAffichee } from './partage/tunnel-csm';
import type { RefusDuOui } from './partage/cibles-console';

/**
 * LA SÉANCE DU CSM DE LA CONSOLE (lot 4 du CSM virtuel) : les routes de `src/http/csm.ts`, sous la session de l'admin. Le
 * panneau mène la boucle : un message, puis un pas après l'autre tant que la suite est due (`pas` rend `suite`).
 */

/** Une entrée du fil telle que le serveur la montre : les textes, et de chaque outil son nom et son état, jamais son résultat. */
export type EntreeCsm =
  | { id: string; role: 'client'; texte: string; le: string }
  | { id: string; role: 'csm'; texte: string; le: string }
  /** Un essai fait dans la console et transmis au CSM (4.4 f) : de quoi le dire en une ligne, jamais sa réponse. */
  | { id: string; role: 'essai'; nom: string; ok: boolean; statut: number | null; le: string }
  /** Une étape de la page « Connecter WhatsApp », transmise pendant que le CSM l'accompagne (4.5) : la question affichée. */
  | { id: string; role: 'tunnel'; etape: string; question: string | null; le: string }
  /**
   * Le clic de la personne sur un bouton que le CSM a préparé, transmis à la séance (parité des deux CSM, lot 6) : le libellé
   * du bouton et ce que le serveur a relu (`faite`, `echouee`, `publie` pour le « Publier » de l'éditeur, ou `refuse` : la
   * page a refusé le clic, rien n'est parti).
   */
  | { id: string; role: 'oui'; go_live: string | null; scenario: string | null; bouton: string; etat: string; le: string }
  | {
    id: string; role: 'outil'; outil: string; etat: EtatAppelCsm; erreur: boolean;
    /** L'écran de ce que l'outil a fait, une adresse complète de la console. */
    ecran: string | null;
    /** L'écran que le CSM ouvre à côté du panneau (`emmener`), un chemin de la console. */
    emmener: string | null;
    /** Le `data-testid` du bouton que le CSM entoure d'un cadre (`montrer`, `src/csm/reperes.ts`). */
    montrer?: string | null;
    /**
     * La page de réservation de l'équipe, sous une demande au Support partie (4.6 a) ; absente d'une API d'avant. Le panneau
     * ne l'ouvre que si elle est en https.
     */
    rendez_vous?: string | null;
    /** Le bouton du oui que l'outil a préparé (lot 6) ; absent d'une API d'avant. */
    go_live?: string | null;
    /** La page de Stripe que l'outil a rendue (lot 12), tant qu'elle existe encore ; absente d'une API d'avant. */
    page_stripe?: string | null;
    /** Le client que l'agence ouvre par un bouton (`src/csm/console/agence.ts`) ; `csm` : le sien l'attend, `demande` déjà écrite. */
    client_a_ouvrir?: { id: string; nom: string; csm: boolean; demande: string | null; vers: string | null } | null;
    le: string;
  };

export type EtatAppelCsm = 'a_accorder' | 'accorde' | 'en_cours' | 'fait' | 'inconnu' | 'refuse' | 'annule';

/** Ce qu'une action du chantier est devenue (`ETATS_ACTION` de `src/csm/fiche-besoin.ts`). */
export type EtatActionCsm = 'propose' | 'valide' | 'construit' | 'teste' | 'en_ligne';

/** La fiche de besoin, telle que le CSM la tient ; lue sans confiance (le panneau n'en affiche que ce qu'il reconnaît). */
export interface FicheCsm {
  demande?: string;
  besoin?: string | null;
  niveau_choisi?: number | null;
  niveaux_proposes?: Array<{ titre?: string; offre?: string; limites?: string }>;
  plan?: string[];
  actions?: Array<{ quoi?: string; etat?: EtatActionCsm }>;
  /** Ce qui a été créé ou réglé, et où le retrouver (un écran de la console, une fiche d'aide). */
  ecrans?: Array<{ quoi?: string; ou?: string }>;
  questions_ouvertes?: string[];
}

export interface SeanceCsm {
  id: string;
  fil: EntreeCsm[];
  fiche: FicheCsm | null;
  en_cours: boolean;
  suite_due: boolean;
  accord: {
    appel_id: string; outil: string; arguments: string; destination: string | null;
    /**
     * `import` : un import qui crée des fiches consentantes, toujours soumis à l'accord (parité des deux CSM, lot 5) ; `cout` :
     * une écriture payée sur le crédit IA (transcrire un vocal), toujours soumise à l'accord, qui dit ce coût (lot 7). Une API
     * d'avant le lot 7 ne rend jamais `cout` ; `ecrasement` : une écriture qui remplace ou vide des valeurs sur des fiches (un
     * champ posé en masse, des champs vidés, lot 7) ou un contenu (un formulaire, un message RCS, un modèle d'e-mail, un
     * brouillon de publicité, un tableau, lot 8), toujours soumise à l'accord, jamais rendue non plus par une API d'avant ; sa
     * phrase dépend de l'outil ; `allumage` : un message automatique allumé (ou laissé allumé), qui part ensuite tout seul à de
     * vrais clients, et `attestation` : l'attestation du marchand donnée sans rien allumer (lot 10), jamais rendues non plus par
     * une API d'avant ; `abonnement` : le numéro fourni rendu ou gardé à la fin du Pro (lot 12).
     */
    raison: 'allumage' | 'sortie' | 'import' | 'cout' | 'abonnement' | 'ecrasement' | 'attestation' | 'ecriture_apres_lecture';
    /** La fiche de besoin qui part avec une demande au Support (4.6 a), telle qu'elle partira ; absente d'une API d'avant. */
    fiche_jointe?: string | null;
    /** L'appel enregistre l'attestation du marchand (un rattrapage, un message allumé) ; absent d'une API d'avant le lot 5. */
    attestation?: boolean;
    /** Le nom actuel de l'objet dont le contenu serait remplacé (lot 8), que l'équipe écrit ; absent d'une API d'avant. */
    objet?: string | null;
    /** Les noms de ce que l'appel cite par identifiant (un scénario, un champ), pour `lignesDeLAccord` ; absent d'une API d'avant. */
    noms?: Record<string, string>;
    /** La relance de panier que l'appel allume éteint l'autre, allumée aujourd'hui ; `null` illisible, absent d'une API d'avant. */
    autre_relance?: boolean | null;
  } | null;
  budget: { offert_restant_eur: number; sur_credit: boolean };
  /** L'outil que le prochain pas exécutera, pour dire l'activité en clair ; `null` : le modèle réfléchit. */
  prochain_outil: string | null;
  ouverte: boolean;
}

/** L'écran que la personne regarde : la clé de nav de la page et son chemin. */
export interface EcranCsm {
  cle: string | null;
  chemin: string;
}

/**
 * L'écran affiché vient d'être écrit par le CSM (l'adresse `ecran` d'un outil fait) : la coquille remonte le contenu de la
 * page, qui relit ses données. Un événement de fenêtre, comme la session expirée.
 */
export const CSM_ECRAN_A_JOUR_EVENT = 'mm:csm-ecran-a-jour';

/**
 * L'attribut qu'un formulaire pose tant qu'il porte des changements non enregistrés (4.4 f) : le panneau du CSM ne quitte ni
 * ne remonte une page qui en porte un. Plus sûr qu'un champ touché : un onglet ou un écran démonte ses champs (l'éditeur d'un
 * appel, le constructeur de formulaire), et une case cochée ne se lit pas comme une saisie (Mes tableaux).
 */
export const NON_ENREGISTRE = 'data-saisie-non-enregistree';

/**
 * La personne vient de cliquer « Essayer » sur un appel enregistré (4.4 f) : l'éditeur de l'appel l'annonce, le panneau le
 * transmet au CSM si son dernier message lie cet appel. Un événement de fenêtre : l'éditeur ne connaît pas le panneau.
 */
export const CSM_ESSAI_EVENT = 'mm:csm-essai';
export interface EssaiCsm {
  requete_id: string;
  nom: string;
  /** L'écran portait des changements non enregistrés de l'appel : l'essai les a pris tels quels. */
  non_enregistre: boolean;
  resultat: ResultatTest;
}

/**
 * La personne vient de cliquer un bouton que le CSM a pu préparer (parité des deux CSM, lot 6, Julien à l'essai 401 : « j'ai
 * appuyé sur Publier les modifications et le CSM aurait dû avancer ») : le bouton d'une page du oui, après un clic qui a
 * abouti ou s'est arrêté sur un refus, ou le « Publier » de l'éditeur d'un scénario. La page l'annonce, le panneau le
 * transmet ; le serveur ne le prend que pour un bouton que le CSM a préparé dans la séance, et relit lui-même ce qui a été fait.
 */
export const CSM_OUI_EVENT = 'mm:csm-oui';
/** `refus` : la page du oui a refusé le clic (le code de son refus) ; le serveur relit que rien n'est parti. */
export type GesteOuiCsm = { go_live_id: string; refus?: RefusDuOui } | { scenario_id: string };

/**
 * L'agence vient de confirmer ce que SON CSM avait préparé (la formule d'un client, sa ligne de crédit) : la page l'annonce, le panneau
 * le dit à la séance, à la place de la personne qui l'aurait écrit (`phrase`). Rien n'est transmis pour un geste qu'il n'a pas préparé, ni
 * une seconde fois. 🔴 La phrase ne porte pas le nom du client : ce client l'écrit, et le CSM la lirait comme une parole de l'agence.
 */
export const CSM_CLIENT_REGLE_EVENT = 'mm:csm-client-regle';
export interface ClientRegleCsm {
  client: string;
  /** La formule confirmée ; `null`, sa ligne de crédit. */
  formule: string | null;
  phrase: string;
}
export const annoncerClientRegle = (g: ClientRegleCsm): void => { window.dispatchEvent(new CustomEvent<ClientRegleCsm>(CSM_CLIENT_REGLE_EVENT, { detail: g })); };

/** Annonce le clic au panneau du CSM, qu'il soit ouvert ou non (il le garde et le transmet dès qu'il peut). */
export function annoncerOuiAuCsm(geste: GesteOuiCsm): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent<GesteOuiCsm>(CSM_OUI_EVENT, { detail: geste }));
  }
}

/** L'aperçu de la réponse transmis au CSM : le serveur n'en garde pas plus pour le modèle. */
const APERCU_TRANSMIS_MAX = 6000;

const base = (tenantId: string): string => `/tenants/${encodeURIComponent(tenantId)}/csm/seance`;
const json = (corps: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(corps), headers: { 'content-type': 'application/json' } });

/**
 * Une séance de l'historique (plan 2026-12-21-csm-historique) : son titre (le premier message de la personne), et, quand on
 * cherche, le texte autour du mot trouvé et le message qui le porte.
 */
export interface ElementHistoriqueCsm {
  id: string;
  titre: string;
  maj_le: string;
  ouverte: boolean;
  extrait: { avant: string; trouve: string; apres: string } | null;
  entree_id: string | null;
}

/** Les séances de l'admin, les plus récentes d'abord ; `q` non vide ne garde que celles qui le contiennent. */
export const historiqueCsm = (tenantId: string, q: string): Promise<{ seances: ElementHistoriqueCsm[] }> =>
  request(`${base(tenantId)}s${q === '' ? '' : `?q=${encodeURIComponent(q)}`}`);

/** Rouvre une séance de l'historique ; celle qui était ouverte y passe. */
export const rouvrirSeanceCsm = (tenantId: string, id: string): Promise<{ seance: SeanceCsm }> =>
  request(`${base(tenantId)}/${encodeURIComponent(id)}/rouvrir`, json({}));

/** La séance ouverte de l'admin, créée s'il n'y en a pas. */
export const ouvrirSeanceCsm = (tenantId: string): Promise<{ seance: SeanceCsm }> =>
  request(base(tenantId), json({}));

export const lireSeanceCsm = (tenantId: string, id: string): Promise<{ seance: SeanceCsm }> =>
  request(`${base(tenantId)}/${encodeURIComponent(id)}`);

export const ecrireAuCsm = (tenantId: string, id: string, texte: string, ecran: EcranCsm): Promise<{ seance: SeanceCsm }> =>
  request(`${base(tenantId)}/${encodeURIComponent(id)}/message`, json({ texte, ecran }));

/**
 * L'essai transmis au CSM : ce qu'il lui faut, jamais les en-têtes ni le corps envoyés (le serveur masque en plus les
 * paramètres secrets de l'adresse) ; `occupee` ou `non_demande` (409) disent qu'il n'est pas entré.
 */
export const essaiAuCsm = (tenantId: string, id: string, e: EssaiCsm): Promise<{ seance: SeanceCsm }> => {
  const r = e.resultat;
  return request(`${base(tenantId)}/${encodeURIComponent(id)}/essai`, json({
    requete_id: e.requete_id,
    nom: e.nom.slice(0, 200),
    non_enregistre: e.non_enregistre,
    resultat: {
      ok: r.ok,
      ...(r.erreur !== undefined ? { erreur: r.erreur.slice(0, 2000) } : {}),
      ...(r.httpStatus !== undefined ? { httpStatus: r.httpStatus } : {}),
      ...(r.dureeMs !== undefined ? { dureeMs: Math.round(r.dureeMs) } : {}),
      ...(r.envoye !== undefined ? { envoye: { url: r.envoye.url.slice(0, 4000), methode: r.envoye.methode.slice(0, 10) } } : {}),
      ...(r.apercu !== undefined ? { apercu: r.apercu.slice(0, APERCU_TRANSMIS_MAX) } : {}),
      ...(r.chemins !== undefined ? { chemins: r.chemins.slice(0, 200).map((c) => c.slice(0, 300)) } : {}),
    },
  }));
};

/**
 * L'étape de la page « Connecter WhatsApp » transmise au CSM (4.5), ses textes bornés comme la route les attend
 * (`corpsDuTunnel`) ; `non_demande` (409) dit qu'il n'accompagne pas la page.
 */
export const tunnelAuCsm = (tenantId: string, id: string, e: EtapeAffichee): Promise<{ seance: SeanceCsm }> =>
  request(`${base(tenantId)}/${encodeURIComponent(id)}/tunnel`, json(corpsDuTunnel(e)));

/**
 * Le clic transmis au CSM (lot 6) ; `non_demande` (409) dit qu'il ne l'attend pas, `occupee` (409) qu'il travaille ou attend
 * un accord, et une route absente (404) une API d'avant : le panneau n'en dit rien.
 */
export const ouiAuCsm = (tenantId: string, id: string, geste: GesteOuiCsm): Promise<{ seance: SeanceCsm }> =>
  request(`${base(tenantId)}/${encodeURIComponent(id)}/oui`, json(geste));

/** Un pas : un appel d'outil en attente, ou un appel au modèle. `suite` : un autre pas est dû. */
export const pasDuCsm = (tenantId: string, id: string): Promise<{ seance: SeanceCsm; suite: boolean }> =>
  request(`${base(tenantId)}/${encodeURIComponent(id)}/pas`, json({}));

export const accorderAuCsm = (tenantId: string, id: string, appelId: string, accorde: boolean): Promise<{ seance: SeanceCsm }> =>
  request(`${base(tenantId)}/${encodeURIComponent(id)}/accord`, json({ appel_id: appelId, accorde }));

export const fermerSeanceCsm = (tenantId: string, id: string): Promise<void> =>
  request(`${base(tenantId)}/${encodeURIComponent(id)}/fermer`, json({}));
