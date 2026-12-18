/**
 * « ÉCRIVEZ-NOUS » PENDANT LA CONNEXION DU NUMÉRO, côté console (lot 4 du tunnel, spec
 * `docs/superpowers/specs/2026-12-17-tunnel-numero-accompagne-design.md` § 10) : ce qui se juge sans navigateur. La
 * fenêtre est `components/EcrireAuSupport.tsx`, la réduction d'une capture `lib/reduire-image.ts`, la route
 * `POST /tenants/:tenantId/support/connexion` (`src/http/support-connexion.ts`).
 *
 * Les bornes d'ici sont celles que le serveur applique ; `tests/support-connexion.test.ts` les tient égales. Une borne
 * dépassée ferait refuser le message entier : la console coupe avant d'envoyer.
 */
export const CAPTURES_MAX = 3;
export const MESSAGE_MAX = 5000;
export const CAPTURE_MAX_OCTETS = 2 * 1024 * 1024;
/** Le plus grand côté d'une capture envoyée : au-delà, l'image est réduite dans le navigateur. */
export const COTE_MAX = 1600;

/**
 * L'événement que le lien « la page Support » de la bulle d'aide émet (`BoutonAide`). L'écran qui sait ouvrir la fenêtre
 * l'ANNULE (`preventDefault`) : le lien reste alors sur la page. Sans écouteur, il mène à `/support` comme avant.
 */
export const ECRIRE_SUPPORT_EVENT = 'mba:ecrire-support';

/** Demande à l'écran d'ouvrir sa fenêtre « Écrivez-nous » : vrai si un écran l'a prise. */
export function demanderEcrireAuSupport(): boolean {
  return !window.dispatchEvent(new Event(ECRIRE_SUPPORT_EVENT, { cancelable: true }));
}

/** Les dimensions d'une capture ramenée à `max` sur son plus grand côté, proportions gardées, jamais agrandie. */
export function dimensionsReduites(largeur: number, hauteur: number, max = COTE_MAX): { largeur: number; hauteur: number } {
  const grand = Math.max(largeur, hauteur);
  const facteur = grand > max ? max / grand : 1;
  return { largeur: Math.max(1, Math.round(largeur * facteur)), hauteur: Math.max(1, Math.round(hauteur * facteur)) };
}

/** Le nombre d'octets qu'un base64 décode, bourrage compris. */
export function octetsDuBase64(base64: string): number {
  if (base64.length === 0) return 0;
  const bourrage = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.floor(base64.length / 4) * 3 - bourrage;
}

/** Les bornes du contexte, champ par champ (`contexteConnexion`, côté serveur). */
export const BORNES_CONTEXTE = { reponses: 2000, cas: 100, etat: 1000, langue: 10, navigateur: 400, ecran: 40, page: 200 } as const;

/** Ce que le navigateur déclare avec le message : du texte, donné tel quel à l'équipe. */
export type ContexteDeclare = { -readonly [K in keyof typeof BORNES_CONTEXTE]?: string };

/** Ce que l'écran sait au moment d'écrire. */
export interface EtatDeclare {
  reponses: ReadonlyArray<{ question: string; reponse: string }>;
  /** L'issue ouverte sous les questions, `null` tant qu'aucune ne l'est. */
  choix: string | null;
  filiere: string;
  parLaLigne: boolean;
  erreur: string | null;
  erreurMeta: string | null;
  contactPerdu: boolean;
  fenetreBloquee: boolean;
  numeroFourni: boolean;
  codeRecu: boolean;
  langue: string;
  navigateur: string;
  largeur: number;
  hauteur: number;
  page: string;
}

/**
 * Le contexte déclaré : les réponses du tunnel, le chemin ouvert, le dernier état de la connexion, la langue, le
 * navigateur, l'écran, la page. Un champ vide n'est pas envoyé ; chacun est coupé à sa borne. La formule n'y est pas :
 * le serveur la lit lui-même, avec l'état du numéro et l'historique de la connexion.
 */
export function contexteDeclare(e: EtatDeclare): ContexteDeclare {
  const etat = [
    e.erreur ? `erreur : ${e.erreur}` : null,
    e.erreurMeta ? `code de Meta : ${e.erreurMeta}` : null,
    e.contactPerdu ? 'contact perdu avec la fenêtre de Meta' : null,
    e.fenetreBloquee ? 'fenêtre peut-être bloquée' : null,
    e.numeroFourni ? 'numéro fourni attribué' : null,
    e.codeRecu ? 'code de vérification affiché' : null,
  ].filter((x): x is string => x !== null).join(' ; ');
  const brut: Record<keyof typeof BORNES_CONTEXTE, string> = {
    reponses: e.reponses.map((r) => `${r.question}=${r.reponse}`).join(', '),
    cas: `${e.choix ?? 'aucun chemin ouvert'} (filière ${e.filiere}${e.parLaLigne ? ', par la ligne de crédit' : ''})`,
    etat,
    langue: e.langue,
    navigateur: e.navigateur,
    ecran: `${e.largeur}x${e.hauteur}`,
    page: e.page,
  };
  const contexte: ContexteDeclare = {};
  for (const cle of Object.keys(BORNES_CONTEXTE) as Array<keyof typeof BORNES_CONTEXTE>) {
    const texte = brut[cle].trim().slice(0, BORNES_CONTEXTE[cle]);
    if (texte.length > 0) contexte[cle] = texte;
  }
  return contexte;
}

/** Ce que la console poste à la route. */
export interface DemandeSupportConnexion {
  message: string;
  captures: Array<{ donnees: string }>;
  contexte: ContexteDeclare;
}
