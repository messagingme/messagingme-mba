import { ARBRE_NUMERO } from './partage/parcours-numero';

const suiteInconnue = (suite: never): never => { throw new Error(`suite du parcours du numéro inconnue : ${suite}`); };

/**
 * L'ARBRE DES QUESTIONS DU PARCOURS NUMÉRO.
 *
 * Une réponse parente reconstruit la branche qui lui appartient : aucune ancienne réponse descendante ne peut survivre.
 * Le composant React ne possède plus sept états indépendants ni la connaissance de l'ordre des remises à zéro.
 *
 * Depuis le 2026-12-17 (Julien, conception `docs/superpowers/specs/2026-12-17-tunnel-numero-accompagne-design.md`), la
 * question de l'application est « Utilisez-vous l'application WhatsApp Business ? » : qui l'utilise y a un numéro, donc
 * Oui mène directement à « Voulez-vous utiliser ce numéro-là ? ». La question « Avez-vous déjà un numéro qui fonctionne
 * sur cette application ? » et sa variante `vide` (l'application sans numéro dedans) n'existent plus. Et « Oui » au
 * compte Meta Business mène aussi à la question de l'application (Julien, le même jour : avec un compte, certains veulent
 * garder leur application, et « Oui » ne leur montrait que l'API) : les trois réponses au compte mènent au même endroit,
 * l'étape `issue_api` n'existe plus, et la réponse au compte ne fait plus que préparer (ses notes, le mode opératoire).
 */

export type ReponseCompteNumero = 'oui' | 'non' | 'nsp';
export type ReponseOuiNon = 'oui' | 'non';
export type DeploiementNumero = 'application' | 'api';
export type VarianteDeploiementNumero = 'sans' | 'second';
/**
 * Où sert déjà le numéro qu'on fournit soi-même par l'API (Julien, 2026-12-17) : libre, il devient le numéro API ; dans
 * WhatsApp Business, on garde l'application ; dans WhatsApp, on installe WhatsApp Business sur le même téléphone, puis on
 * la garde. Jamais vers un autre numéro.
 */
export type ReponseSertNumero = 'libre' | 'business' | 'whatsapp';

type OrigineDeploiement =
  | { compte: ReponseCompteNumero; application: 'non'; variante: 'sans' }
  | { compte: ReponseCompteNumero; application: 'oui'; memeNumero: 'non'; variante: 'second' };

export type EtatQuestionsNumero =
  | { etape: 'compte'; compte: null }
  | { etape: 'application'; compte: ReponseCompteNumero; application: null }
  | { etape: 'meme_numero'; compte: ReponseCompteNumero; application: 'oui'; memeNumero: null }
  | { etape: 'coexistence'; compte: ReponseCompteNumero; application: 'oui'; memeNumero: 'oui' }
  | (OrigineDeploiement & { etape: 'deploiement'; deploiement: null })
  | (OrigineDeploiement & { etape: 'fournir'; deploiement: 'application'; fournir: ReponseOuiNon | null })
  | (OrigineDeploiement & { etape: 'numero_api'; deploiement: 'api'; numero: ReponseOuiNon | null; sert: ReponseSertNumero | null });

export const QUESTIONS_NUMERO_INITIALES: EtatQuestionsNumero = { etape: 'compte', compte: null };

export type ReponseQuestionNumero =
  | { question: 'compte'; reponse: ReponseCompteNumero }
  | { question: 'application'; reponse: ReponseOuiNon }
  | { question: 'meme_numero'; reponse: ReponseOuiNon }
  | { question: 'deploiement'; reponse: DeploiementNumero }
  | { question: 'fournir'; reponse: ReponseOuiNon }
  | { question: 'numero'; reponse: ReponseOuiNon }
  | { question: 'sert'; reponse: ReponseSertNumero };

export interface ReponsesQuestionsNumero {
  compte: ReponseCompteNumero | null;
  application: ReponseOuiNon | null;
  memeNumero: ReponseOuiNon | null;
  variante: VarianteDeploiementNumero | null;
  deploiement: DeploiementNumero | null;
  fournir: ReponseOuiNon | null;
  numero: ReponseOuiNon | null;
  sert: ReponseSertNumero | null;
}

function origineDe(e: EtatQuestionsNumero): OrigineDeploiement | null {
  if (!('variante' in e)) return null;
  if (e.variante === 'sans') return { compte: e.compte, application: 'non', variante: 'sans' };
  return { compte: e.compte, application: 'oui', memeNumero: 'non', variante: 'second' };
}

/** La projection que le rendu lit. Elle ne peut provenir que d'un état valide construit par le réducteur. */
export function reponsesDesQuestionsNumero(e: EtatQuestionsNumero): ReponsesQuestionsNumero {
  return {
    compte: e.compte,
    application: 'application' in e ? e.application : null,
    memeNumero: 'memeNumero' in e ? e.memeNumero : null,
    variante: 'variante' in e ? e.variante : null,
    deploiement: 'deploiement' in e ? e.deploiement : null,
    fournir: 'fournir' in e ? e.fournir : null,
    numero: 'numero' in e ? e.numero : null,
    sert: 'sert' in e ? e.sert : null,
  };
}

/** Une réponse hors de la branche courante est ignorée ; une réponse parente remplace toute sa descendance. */
export function repondreAuxQuestionsNumero(e: EtatQuestionsNumero, action: ReponseQuestionNumero): EtatQuestionsNumero {
  switch (action.question) {
    case 'compte': {
      // Elle n'aiguille plus (2026-12-17) : changée, elle garde la suite déjà répondue.
      const suite = ARBRE_NUMERO.compte[action.reponse];
      if (suite !== 'application') return suiteInconnue(suite);
      return e.compte === null ? { etape: 'application', compte: action.reponse, application: null } : { ...e, compte: action.reponse };
    }
    case 'application': {
      if (e.compte === null) return e;
      const suite = ARBRE_NUMERO.application[action.reponse];
      if (suite === 'meme-numero') return { etape: 'meme_numero', compte: e.compte, application: 'oui', memeNumero: null };
      if (suite === 'deploiement') return { etape: 'deploiement', compte: e.compte, application: 'non', variante: 'sans', deploiement: null };
      return suiteInconnue(suite);
    }
    case 'meme_numero': {
      if (!('application' in e) || e.application !== 'oui') return e;
      const suite = ARBRE_NUMERO.memeNumero[action.reponse];
      if (suite === 'garder') return { etape: 'coexistence', compte: e.compte, application: 'oui', memeNumero: 'oui' };
      if (suite === 'deploiement-second') return { etape: 'deploiement', compte: e.compte, application: 'oui', memeNumero: 'non', variante: 'second', deploiement: null };
      return suiteInconnue(suite);
    }
    case 'deploiement': {
      const origine = origineDe(e);
      if (origine === null) return e;
      const suite = ARBRE_NUMERO.deploiement[action.reponse];
      if (suite === 'fournir') return { ...origine, etape: 'fournir', deploiement: 'application', fournir: null };
      if (suite === 'numero') return { ...origine, etape: 'numero_api', deploiement: 'api', numero: null, sert: null };
      return suiteInconnue(suite);
    }
    case 'fournir':
      return e.etape === 'fournir' ? { ...e, fournir: action.reponse } : e;
    case 'numero':
      return e.etape === 'numero_api' ? { ...e, numero: action.reponse, sert: null } : e;
    case 'sert':
      // Seulement pour son propre numéro (« Non merci » au numéro fourni).
      return e.etape === 'numero_api' && e.numero === 'non' ? { ...e, sert: action.reponse } : e;
  }
}

/** Les réponses que l'arbre d'aujourd'hui connaît, question par question. */
const REPONSES_CONNUES: Readonly<Record<ReponseQuestionNumero['question'], readonly string[]>> = {
  compte: ['oui', 'non', 'nsp'],
  application: ['oui', 'non'],
  meme_numero: ['oui', 'non'],
  deploiement: ['application', 'api'],
  fournir: ['oui', 'non'],
  numero: ['oui', 'non'],
  sert: ['libre', 'business', 'whatsapp'],
};

/**
 * Une réponse que l'arbre d'aujourd'hui connaît. La mémoire de l'onglet (`tunnel-garde.ts`) peut porter celles d'un arbre
 * d'avant un déploiement (`numero_application`, retirée le 2026-12-17) : elles ne passent pas.
 */
export function estReponseQuestionNumero(x: unknown): x is ReponseQuestionNumero {
  if (typeof x !== 'object' || x === null) return false;
  const { question, reponse } = x as { question?: unknown; reponse?: unknown };
  if (typeof question !== 'string' || typeof reponse !== 'string') return false;
  // Un tableau, jamais `in` : `toString` ou `constructor` sont « dans » tout objet.
  const connues = (REPONSES_CONNUES as Readonly<Record<string, unknown>>)[question];
  return Array.isArray(connues) && connues.includes(reponse);
}

/** Les réponses qui mènent à cet état, dans l'ordre de l'arbre : ce que l'onglet garde (2026-12-17). */
export function reponsesDeLEtat(e: EtatQuestionsNumero): ReponseQuestionNumero[] {
  const r = reponsesDesQuestionsNumero(e);
  const liste: ReponseQuestionNumero[] = [];
  if (r.compte !== null) liste.push({ question: 'compte', reponse: r.compte });
  if (r.application !== null) liste.push({ question: 'application', reponse: r.application });
  if (r.memeNumero !== null) liste.push({ question: 'meme_numero', reponse: r.memeNumero });
  if (r.deploiement !== null) liste.push({ question: 'deploiement', reponse: r.deploiement });
  if (r.fournir !== null) liste.push({ question: 'fournir', reponse: r.fournir });
  if (r.numero !== null) liste.push({ question: 'numero', reponse: r.numero });
  if (r.sert !== null) liste.push({ question: 'sert', reponse: r.sert });
  return liste;
}

/** L'état que des réponses gardées redonnent : chacune passe par le réducteur, une réponse inconnue est ignorée. */
export function rejouer(reponses: readonly unknown[]): EtatQuestionsNumero {
  return reponses.filter(estReponseQuestionNumero).reduce(repondreAuxQuestionsNumero, QUESTIONS_NUMERO_INITIALES);
}
