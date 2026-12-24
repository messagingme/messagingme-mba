import {
  BOUTONS_DU_CHOIX, CSM_TUNNEL_EVENT, estUnGesteDuTunnel, ZONES_DU_TUNNEL, type EtapeAffichee, type ZoneALEcran,
} from './partage/tunnel-csm';
import type { ModeNumero } from './partage/parcours-numero';
import { reponsesDesQuestionsNumero, type EtatQuestionsNumero, type VarianteDeploiementNumero } from './parcours-numero';
import {
  CARTES_MEME_NUMERO, DEPLOIEMENT_SECOND, precisionHistorique, QUESTION_APPLICATION, QUESTION_COMPTE, QUESTION_DEPLOIEMENT, QUESTION_FOURNIR,
  QUESTION_HISTORIQUE, QUESTION_LIGNE_NUMERO, QUESTION_MEME_NUMERO, QUESTION_NUMERO, QUESTION_PAIEMENT, QUESTION_SERT, type CarteChoix,
} from './questions-numero';

/**
 * L'ÉTAPE QUE LA PAGE « CONNECTER WHATSAPP » AFFICHE, telle qu'elle l'annonce au panneau du CSM (lot 4, livraison 4.5 ;
 * décision de Julien : le CSM accompagne la page, question par question). Lue de l'arbre des questions
 * (`EtatQuestionsNumero`) et du chemin choisi, avec les textes de la page, dans la langue de la personne : le CSM explique
 * ce qu'elle voit, et lie chaque réponse par sa clé de zone (`web/lib/partage/tunnel-csm.ts`).
 */

type Traduire = (fr: string, en?: string) => string;
type Texte = { readonly fr: string; readonly en: string };

function laQuestion(t: Traduire, q: { texte: Texte; precision?: Texte }, reponses: ReadonlyArray<readonly [string, Texte]>) {
  return {
    texte: t(q.texte.fr, q.texte.en),
    precision: q.precision === undefined ? null : t(q.precision.fr, q.precision.en),
    reponses: reponses.map(([zone, l]) => ({ zone, libelle: t(l.fr, l.en) })),
  };
}

/**
 * Une carte à puces en une ligne, pour le CSM (2026-12-17) : son titre, ce qu'on gagne (+), ce qu'on n'a pas (-), son
 * pied. Il explique ainsi les cartes que l'écran montre, et non deux boutons « Oui » et « Non » sans leur sens.
 */
function carteEnLigne(t: Traduire, c: CarteChoix): string {
  return [
    `« ${t(c.titre.fr, c.titre.en)} »`, ...c.plus.map((x) => `+ ${t(x.fr, x.en)}`), ...c.moins.map((x) => `- ${t(x.fr, x.en)}`),
    ...(c.pied ? [t(c.pied.fr, c.pied.en)] : []),
  ].join(' ');
}

/** Une question à cartes : sa précision, puis une ligne par carte. */
function avecLesCartes(q: ReturnType<typeof laQuestion>, t: Traduire, cartes: readonly CarteChoix[]): ReturnType<typeof laQuestion> {
  return { ...q, precision: [q.precision, ...cartes.map((c) => carteEnLigne(t, c))].filter((l): l is string => l !== null && l !== '').join('\n') };
}

/**
 * `historique` : la carte qui garde l'application demande d'abord s'il faut reprendre les anciennes conversations. Son
 * bouton n'est pas encore à l'écran, la question l'est.
 */
export function etapeAffichee(
  e: EtatQuestionsNumero, choix: ModeNumero | null, t: Traduire, historique: { places: number | null; jours: number } | null = null,
): EtapeAffichee {
  if (historique !== null) {
    return {
      ...etapeAffichee(e, choix, t), boutons: [],
      question: laQuestion(t, { texte: QUESTION_HISTORIQUE.texte, precision: precisionHistorique(historique) }, [
        ['historique-oui', QUESTION_HISTORIQUE.oui], ['historique-non', QUESTION_HISTORIQUE.non],
      ]),
    };
  }
  const r = reponsesDesQuestionsNumero(e);
  const deja = Object.fromEntries(Object.entries(r).filter((x): x is [string, string] => typeof x[1] === 'string'));
  const etape = (cle: EtapeAffichee['etape'], question: EtapeAffichee['question'], boutons: readonly string[] = []): EtapeAffichee =>
    ({ etape: cle, deja, question, boutons });
  if (choix !== null) return etape(`choix:${choix}`, null, BOUTONS_DU_CHOIX[choix]);
  switch (e.etape) {
    case 'compte':
      return etape('compte', laQuestion(t, QUESTION_COMPTE, [
        ['compte-oui', QUESTION_COMPTE.oui], ['compte-non', QUESTION_COMPTE.non], ['compte-nsp', QUESTION_COMPTE.nsp],
      ]));
    case 'application':
      return etape('application', laQuestion(t, QUESTION_APPLICATION, [
        ['application-oui', QUESTION_APPLICATION.oui], ['application-non', QUESTION_APPLICATION.non],
      ]));
    case 'meme_numero':
      return etape('meme_numero', avecLesCartes(laQuestion(t, QUESTION_MEME_NUMERO, [
        ['meme-numero-oui', QUESTION_MEME_NUMERO.oui], ['meme-numero-non', QUESTION_MEME_NUMERO.non],
      ]), t, [CARTES_MEME_NUMERO.oui, CARTES_MEME_NUMERO.non]));
    case 'coexistence':
      return etape('coexistence', null, ['fenetre-coexistence']);
    case 'deploiement':
      return etape('deploiement', avecLesCartes(laQuestion(t, QUESTION_DEPLOIEMENT, [
        ['deploiement-application', carteApplication(e.variante).titre], ['deploiement-api', QUESTION_DEPLOIEMENT.api.titre],
      ]), t, [carteApplication(e.variante), QUESTION_DEPLOIEMENT.api]));
    case 'fournir':
      if (e.fournir === null) {
        return etape('fournir', laQuestion(t, QUESTION_FOURNIR, [['fournir-oui', QUESTION_FOURNIR.oui], ['fournir-non', QUESTION_FOURNIR.non]]));
      }
      // « Oui » ouvre le numéro fourni sous les questions (`choix:fourni_application`) : répondu sans issue ouverte (son
      // choix refusé par le serveur), rien ne se clique ; « Non merci » garde l'application ici.
      return etape('fournir', null, e.fournir === 'oui' ? [] : ['fenetre-coexistence']);
    case 'numero_api':
      if (e.numero === null) {
        return etape('numero_api', laQuestion(t, QUESTION_NUMERO, [['numero-oui', QUESTION_NUMERO.oui], ['numero-non', QUESTION_NUMERO.non]]));
      }
      // Son propre numéro : où sert-il déjà ? (Julien, 2026-12-17.) Sa réponse ouvre l'issue sous les questions.
      if (e.numero === 'non' && e.sert === null) {
        return etape('numero_api', laQuestion(t, QUESTION_SERT, [
          ['sert-libre', QUESTION_SERT.libre], ['sert-business', QUESTION_SERT.business], ['sert-whatsapp', QUESTION_SERT.whatsapp],
        ]));
      }
      // La réponse ouvre son issue sous les questions (`choix:fourni`, `choix:apporte`, `choix:coexistence`) : sans elle, rien.
      return etape('numero_api', null, []);
  }
}

/**
 * La première question de la page, « Quelle solution pour payer vos messages Meta ? » (`QuiRegleMeta`), avec ce que
 * chacune de ses deux rangées affiche (`carte`, `ligne`, lus à l'écran par `texteAffiche`) : le prix de la ligne, son
 * état (grisée, sur demande), ses avertissements. Le CSM n'en dit rien de mémoire (relecture de la 4.5).
 */
export function etapeDuPaiement(t: Traduire, affiche: { carte: string; ligne: string }): EtapeAffichee {
  return {
    etape: 'paiement', deja: {}, boutons: [],
    question: {
      texte: t(QUESTION_PAIEMENT.texte.fr, QUESTION_PAIEMENT.texte.en),
      precision: [t(QUESTION_PAIEMENT.precision.fr, QUESTION_PAIEMENT.precision.en), affiche.carte, affiche.ligne].filter((l) => l !== '').join('\n'),
      reponses: [
        { zone: 'paiement-carte', libelle: t(QUESTION_PAIEMENT.carte.titre.fr, QUESTION_PAIEMENT.carte.titre.en) },
        { zone: 'paiement-ligne', libelle: t(QUESTION_PAIEMENT.credit.titre.fr, QUESTION_PAIEMENT.credit.titre.en) },
      ],
    },
  };
}

/**
 * La question du numéro de la ligne de crédit (`QuiRegleMeta`, une Entreprise ou l'option payée), telle que l'écran
 * l'affiche (essai 372 : jamais annoncée, le CSM n'en savait ni les réponses ni celle de la personne). Sans réponse : la
 * question, la phrase de la ligne sous l'étape (`precision`, lue à l'écran) et ses deux réponses ; « J’utilise un numéro
 * existant » choisie : plus de question, son bouton. « J’ai besoin d’un numéro » : le parcours du numéro fourni s'annonce.
 */
export function etapeDeLaLigne(t: Traduire, o: { texte: Texte; precision: string; choisie: 'mien' | null }): EtapeAffichee {
  return {
    etape: 'ligne', deja: {}, boutons: o.choisie === 'mien' ? ['ligne-connecter'] : [],
    question: o.choisie !== null ? null : {
      texte: t(o.texte.fr, o.texte.en),
      precision: o.precision === '' ? null : o.precision,
      reponses: [
        { zone: 'ligne-mien', libelle: t(QUESTION_LIGNE_NUMERO.mien.fr, QUESTION_LIGNE_NUMERO.mien.en) },
        { zone: 'ligne-notre', libelle: t(QUESTION_LIGNE_NUMERO.notre.fr, QUESTION_LIGNE_NUMERO.notre.en) },
      ],
    },
  };
}

/**
 * CE QUI SE CLIQUE À L'ÉCRAN, LU À L'ÉCRAN (essai 372, Julien : « si il dit de cliquer sur B et qu'en fait B est écrit A
 * dans l'app, ça marche pas ») : chaque réponse et chaque bouton de la liste fermée que la page affiche, un bouton ou un
 * lien visibles, de haut en bas, avec la première ligne de son texte (son libellé, tel que l'écran l'écrit) et la réponse
 * choisie (`aria-pressed`). Une zone qui n'est ni un bouton ni un lien (la rangée de la ligne de crédit) n'y est pas : la
 * question qui la porte l'annonce.
 */
export function ecranDuTunnel(): ZoneALEcran[] {
  const vus: Array<{ el: HTMLElement; zone: ZoneALEcran }> = [];
  for (const [cle, testid] of Object.entries(ZONES_DU_TUNNEL)) {
    if (!estUnGesteDuTunnel(cle)) continue;
    const el = document.querySelector(`[data-testid="${CSS.escape(testid)}"]`);
    if (!(el instanceof HTMLElement) || !el.matches('button, a') || el.getClientRects().length === 0) continue;
    const libelle = (el.innerText || el.textContent || '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).find((l) => l !== '');
    if (libelle === undefined) continue;
    vus.push({ el, zone: { zone: cle, libelle, choisie: el.getAttribute('aria-pressed') === 'true' } });
  }
  return vus.sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).map((v) => v.zone);
}

/**
 * Annonce l'étape au panneau du CSM (`CSM_TUNNEL_EVENT`), avec ce que l'écran affiche, si elle a changé depuis `derniere`
 * (la dernière annonce du composant, qu'il tient). Appelée à CHAQUE rendu : ce qui s'affiche change aussi sans que
 * l'étape change (un bouton qui en remplace un autre une fois l'abonnement lu, le numéro obtenu). Rend la clé annoncée.
 */
export function annoncerEtape(e: EtapeAffichee, derniere: string): string {
  const detail: EtapeAffichee = { ...e, ecran: ecranDuTunnel() };
  const cle = JSON.stringify(detail);
  if (cle !== derniere) window.dispatchEvent(new CustomEvent(CSM_TUNNEL_EVENT, { detail }));
  return cle;
}

/** Le texte qu'un élément de la page affiche, ses lignes séparées par « / », ou une chaîne vide s'il n'y est pas. */
export function texteAffiche(testid: string): string {
  const el = document.querySelector(`[data-testid="${CSS.escape(testid)}"]`);
  if (!(el instanceof HTMLElement)) return '';
  return (el.innerText || el.textContent || '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l !== '').join(' / ');
}

/** La carte « application » de la question du déploiement : un 2e compte, pour qui a déjà un autre numéro dans l'application. */
function carteApplication(variante: VarianteDeploiementNumero): CarteChoix {
  return variante === 'second' ? DEPLOIEMENT_SECOND : QUESTION_DEPLOIEMENT.application;
}
