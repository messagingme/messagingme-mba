/**
 * LA PAGE « CONNECTER WHATSAPP » ACCOMPAGNÉE PAR LE CSM (lot 4 du CSM virtuel, livraison 4.5). Décision de Julien du
 * 2026-12-10 : le CSM ne repose pas les questions du numéro dans le panneau ; la page les pose une à une, et à chaque
 * question affichée il explique dans le panneau ce qu'elle veut dire et entoure ce qu'il y a à cliquer. Partagé par la
 * page (`QuiRegleMeta` et `ParcoursNumero`, qui posent ces `data-testid` et annoncent l'étape affichée), le panneau (qui la transmet) et l'API
 * (la route qui la reçoit, la consigne, les liens `[phrase](objet:tunnel:<clé>)` du CSM).
 *
 * 🔴 Une liste FERMÉE : un lien du CSM vers une clé absente d'ici n'entoure rien. `tests/csm-tunnel.test.ts` exige que
 * chaque `data-testid` soit porté par la page.
 */
import { MODES_NUMERO, type ModeNumero } from './parcours-numero';

/** Les questions de la page, par leur clé de zone (celle du `data-testid` de leur cadre, `question-<clé>`). */
export const QUESTIONS_DU_TUNNEL = {
  compte: ['oui', 'non', 'nsp'],
  application: ['oui', 'non'],
  'meme-numero': ['oui', 'non'],
  deploiement: ['application', 'api'],
  fournir: ['oui', 'non'],
  numero: ['oui', 'non'],
  sert: ['libre', 'business', 'whatsapp'],
  // Avant la fenêtre qui garde l'application : reprendre ses anciennes conversations ?
  historique: ['oui', 'non'],
} as const;
export type QuestionDuTunnel = keyof typeof QUESTIONS_DU_TUNNEL;

/** Les `data-testid` d'une question et de ses réponses, tels que la page les pose (une seule fonction, ici). */
export const TESTID_TUNNEL = {
  question: (q: QuestionDuTunnel): string => `question-${q}`,
  reponse: (q: QuestionDuTunnel, r: string): string => `question-${q}-${r}`,
} as const;

/**
 * Les boutons et les cartes des issues du tunnel (après les questions), par leur clé de zone. La valeur est le
 * `data-testid` que la page porte déjà (les e2e du numéro les visent : ils gardent leur valeur).
 */
export const BOUTONS_DU_TUNNEL = {
  // La première question de la page, « Quelle solution pour payer vos messages Meta ? » (`QuiRegleMeta`) : ses deux cartes.
  'paiement-carte': 'carte-meta-choisir',
  'paiement-ligne': 'carte-credit-wa',
  // La question de la ligne de crédit, « Quel numéro voulez-vous connecter ? » (`QuiRegleMeta`, essai 372 : le CSM ne
  // pouvait pas montrer « J’utilise un numéro existant ») : ses deux réponses, et « Connecter mon numéro » sous la première.
  'ligne-mien': 'ligne-numero-mien',
  'ligne-notre': 'ligne-numero-notre',
  'ligne-connecter': 'carte-credit-wa-connecter-ligne',
  'fenetre-meta': 'ouvrir-fenetre-meta',
  'fenetre-coexistence': 'ouvrir-fenetre-coexistence',
  'obtenir-numero': 'obtenir-numero',
  'payer-numero': 'payer-numero',
  'video-numero-fourni': 'video-numero-fourni',
} as const;
export type BoutonDuTunnel = keyof typeof BOUTONS_DU_TUNNEL;

/**
 * Les blocs qui portent plusieurs gestes au choix, hors des questions de l'arbre : la question du paiement (ses deux
 * rangées), celle du numéro de la ligne de crédit et les cartes de l'issue de l'API. Ils se nomment et s'entourent ; ce
 * ne sont pas des gestes.
 */
export const BLOCS_DU_TUNNEL = {
  paiement: 'qui-regle-meta',
  ligne: 'ligne-numero',
} as const;

/** Toutes les zones désignables : chaque question, chacune de ses réponses (`<question>-<réponse>`), chaque bouton, chaque bloc. */
export const ZONES_DU_TUNNEL: Readonly<Record<string, string>> = Object.fromEntries([
  ...(Object.keys(QUESTIONS_DU_TUNNEL) as QuestionDuTunnel[]).flatMap((q) => [
    [q, TESTID_TUNNEL.question(q)] as const,
    ...QUESTIONS_DU_TUNNEL[q].map((r) => [`${q}-${r}`, TESTID_TUNNEL.reponse(q, r)] as const),
  ]),
  ...Object.entries(BOUTONS_DU_TUNNEL),
  ...Object.entries(BLOCS_DU_TUNNEL),
]);

/** Une clé de zone désigne-t-elle un GESTE (une réponse, un bouton) plutôt qu'une question ou un bloc ? */
export const estUnGesteDuTunnel = (cle: string): boolean =>
  Object.hasOwn(ZONES_DU_TUNNEL, cle) && !Object.hasOwn(QUESTIONS_DU_TUNNEL, cle) && !Object.hasOwn(BLOCS_DU_TUNNEL, cle);

/** Les réponses de chaque question, les deux rangées du paiement, les cartes de l'issue : chacune, et le bloc qui les porte. */
const BLOC_DES_ALTERNATIVES: Readonly<Record<string, string>> = Object.fromEntries([
  ...(Object.keys(QUESTIONS_DU_TUNNEL) as QuestionDuTunnel[]).flatMap((q) => QUESTIONS_DU_TUNNEL[q].map((r) => [`${q}-${r}`, q] as const)),
  ['paiement-carte', 'paiement'], ['paiement-ligne', 'paiement'],
  ['ligne-mien', 'ligne'], ['ligne-notre', 'ligne'],
]);

/**
 * DES ALTERNATIVES LIÉES ENSEMBLE (relecture de la 4.5) : un message qui lie deux réponses de la même question (ou deux
 * cartes du même bloc) POSE la question. Le panneau entoure alors leur bloc, la flèche partant du premier de ces liens,
 * au lieu d'entourer la première réponse, ce qui choisirait pour la personne. `zones` : les zones des liens du message,
 * dans l'ordre, `null` pour un lien hors de la page ; rend le bloc et le rang de son premier lien, ou `null`.
 */
export function blocDesAlternatives(zones: ReadonlyArray<string | null>): { bloc: string; rang: number } | null {
  const vus = new Map<string, { zones: Set<string>; rang: number }>();
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (z === null || z === undefined || !Object.hasOwn(BLOC_DES_ALTERNATIVES, z)) continue;
    const bloc = BLOC_DES_ALTERNATIVES[z]!;
    const v = vus.get(bloc) ?? { zones: new Set<string>(), rang: i };
    v.zones.add(z);
    vus.set(bloc, v);
    if (v.zones.size >= 2) return { bloc, rang: v.rang };
  }
  return null;
}

/**
 * Les étapes que la page annonce : le paiement, la question du numéro de la ligne de crédit (`ligne`, une Entreprise ou
 * l'option payée), celles de l'arbre des questions (`EtatQuestionsNumero.etape`, `web/lib/parcours-numero.ts`), puis le
 * chemin choisi (`choix:<mode>`) une fois une issue prise.
 */
export const ETAPES_DU_TUNNEL = [
  'paiement', 'ligne', 'compte', 'application', 'meme_numero', 'coexistence', 'deploiement', 'fournir',
  'numero_api', ...MODES_NUMERO.map((m) => `choix:${m}` as const),
] as const;
export type EtapeDuTunnel = (typeof ETAPES_DU_TUNNEL)[number];

/** Les boutons de chaque chemin choisi (`choix:<mode>`), par leur clé de zone : ceux que sa carte peut afficher. */
export const BOUTONS_DU_CHOIX: Readonly<Record<ModeNumero, readonly BoutonDuTunnel[]>> = {
  coexistence: ['fenetre-coexistence'],
  apporte: ['fenetre-meta'],
  fourni: ['obtenir-numero', 'payer-numero', 'video-numero-fourni', 'fenetre-meta'],
  fourni_application: ['obtenir-numero', 'payer-numero'],
};

/**
 * Une zone qui se clique à l'écran, LUE À L'ÉCRAN (essai 372, Julien : « faut que les instructions soient rigoureusement
 * identiques au format des boutons ») : sa clé, son libellé tel que l'écran l'écrit, et si c'est la réponse choisie.
 */
export interface ZoneALEcran { zone: string; libelle: string; choisie: boolean }

/** Ce qu'une étape transmet de l'écran, au plus : plus que les zones de la liste fermée, jamais affichées ensemble. */
export const ECRAN_MAX = 40;

/**
 * L'étape affichée, telle que la page l'annonce et que le panneau la transmet : sa clé, ce que la personne a déjà
 * répondu, et la question affichée (son texte, sa précision, ses réponses avec leur clé de zone), ou les boutons que
 * l'issue PEUT afficher. Les textes sont ceux de la page, dans la langue de la personne. `ecran` : ce qui s'y clique
 * vraiment, de haut en bas (essai 372 : un bouton « payer » que l'écran n'affichait pas, un autre nommé de sa clé) ;
 * le CSM le lit à la place des boutons possibles. Facultatif : une console d'avant ne l'envoie pas.
 */
export interface EtapeAffichee {
  etape: EtapeDuTunnel;
  deja: Readonly<Record<string, string>>;
  question: { texte: string; precision: string | null; reponses: ReadonlyArray<{ zone: string; libelle: string }> } | null;
  boutons: readonly string[];
  ecran?: readonly ZoneALEcran[];
}

/** La page l'annonce à chaque étape (un événement de fenêtre : elle ne connaît pas le panneau). */
export const CSM_TUNNEL_EVENT = 'mm:csm-tunnel';

/**
 * Le corps que le panneau envoie à la route de l'étape (`POST .../csm/seance/:id/tunnel`), ses textes bornés comme la
 * route les borne. Écrit une seule fois : `tests/csm-tunnel.test.ts` fait passer chaque étape que la page peut annoncer
 * par le schéma de la route (relecture de la 4.5 : une réponse ajoutée côté page, refusée en 400, en silence).
 */
export function corpsDuTunnel(e: EtapeAffichee) {
  return {
    etape: e.etape,
    deja: e.deja,
    question: e.question === null ? null : {
      texte: e.question.texte.slice(0, 500),
      precision: e.question.precision === null ? null : e.question.precision.slice(0, 1500),
      reponses: e.question.reponses.slice(0, 6).map((r) => ({ zone: r.zone, libelle: r.libelle.slice(0, 200) })),
    },
    boutons: e.boutons.slice(0, 12),
    ...(e.ecran === undefined ? {} : {
      ecran: e.ecran.slice(0, ECRAN_MAX).map((z) => ({ zone: z.zone, libelle: z.libelle.slice(0, 200), choisie: z.choisie })),
    }),
  };
}

/** Une entrée du fil, réduite à ce que les règles ci-dessous lisent (la vue du panneau comme le fil en base). */
export interface EntreeLue { role: string; texte?: string | null; emmener?: string | null; montrer?: string | null; outil?: string }

/**
 * Les rôles d'entrée qui viennent de la personne : un message, ou ce que la console transmet de son geste (un essai, une
 * étape de la page du numéro, le clic sur un bouton que le CSM a préparé, parité des deux CSM, lot 6).
 */
const DE_LA_PERSONNE: ReadonlySet<string> = new Set(['client', 'essai', 'tunnel', 'oui']);

/**
 * Ce que le CSM a fait depuis la dernière entrée de la personne : ses textes et les écrans qu'il a ouverts. Une réponse
 * du CSM qui appelle un outil puis parle encore compte en entier (relecture de la 4.4 f : seul le dernier texte comptait,
 * et « Cliquez Essayer » suivi d'un outil puis de « C'est noté » ne transmettait plus l'essai).
 */
export function depuisLaPersonne(fil: readonly EntreeLue[]): { textes: string[]; ecrans: string[] } {
  const textes: string[] = [];
  const ecrans: string[] = [];
  for (let i = fil.length - 1; i >= 0; i--) {
    const e = fil[i]!;
    if (DE_LA_PERSONNE.has(e.role)) break;
    if (e.role === 'csm' && typeof e.texte === 'string' && e.texte.trim() !== '') textes.push(e.texte);
    if (e.role === 'outil' && typeof e.emmener === 'string') ecrans.push(e.emmener);
  }
  return { textes, ecrans };
}

/**
 * Le CSM a-t-il MONTRÉ quelque chose de précis depuis la dernière entrée de la personne : un élément entouré, ou l'écran
 * d'une action ? L'outil `emmener`, qui ouvre un écran sans rien y entourer, n'en est pas : son message peut encore désigner
 * l'objet dont il parle ; vers la carte d'une intégration, il l'entoure (`montrer`, essai 435), et c'en est un. Le DERNIER écran tranche : « étiquette Anna, puis montre-moi ma campagne » finit sur l'écran des
 * campagnes, et la campagne nommée s'y entoure.
 */
export function aDejaMontre(fil: readonly EntreeLue[]): boolean {
  for (let i = fil.length - 1; i >= 0; i--) {
    const e = fil[i]!;
    if (DE_LA_PERSONNE.has(e.role)) return false;
    if (e.role !== 'outil') continue;
    if (typeof e.montrer === 'string') return true;
    if (typeof e.emmener === 'string') return e.outil !== 'emmener';
  }
  return false;
}

/** L'adresse de la page « Connecter WhatsApp » (la carte de la console, `src/mcp/ecran.ts`). */
export const PAGE_DU_TUNNEL = '/connecter-whatsapp';

/**
 * Le CSM accompagne-t-il la page ? Depuis la dernière entrée de la personne, il en a lié une zone
 * (`[phrase](objet:tunnel:<clé>)`) ou il l'a ouverte (`emmener`). C'est la condition pour que l'étape affichée lui soit
 * transmise, au panneau comme à la route : une page parcourue sans lui ne lui coûte rien.
 */
export function accompagneLeTunnel(fil: readonly EntreeLue[]): boolean {
  const { textes, ecrans } = depuisLaPersonne(fil);
  return textes.some((t) => t.includes('](objet:tunnel:')) || ecrans.some((c) => c.split(/[?#]/)[0] === PAGE_DU_TUNNEL);
}
