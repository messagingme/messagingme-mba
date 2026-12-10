import { BOUTONS_DU_CHOIX, type EtapeAffichee } from './partage/tunnel-csm';
import type { ModeNumero } from './partage/parcours-numero';
import { reponsesDesQuestionsNumero, type EtatQuestionsNumero, type VarianteDeploiementNumero } from './parcours-numero';
import {
  DEPLOIEMENT_SECOND, QUESTION_APPLICATION, QUESTION_COMPTE, QUESTION_DEPLOIEMENT, QUESTION_FOURNIR, QUESTION_MEME_NUMERO,
  QUESTION_NUMERO, QUESTION_NUMERO_APPLICATION, QUESTION_PAIEMENT,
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

/** Les boutons d'une issue de l'API : son propre numéro seul, ou aussi un numéro de chez nous. */
const issueApi = (seulementLeSien: boolean) =>
  (seulementLeSien ? ['choix-apporte', 'choix-coexistence'] : ['choix-fourni', 'choix-apporte', 'choix-coexistence']);

export function etapeAffichee(e: EtatQuestionsNumero, choix: ModeNumero | null, t: Traduire): EtapeAffichee {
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
    case 'issue_api':
      return etape('issue_api', null, issueApi(false));
    case 'application':
      return etape('application', laQuestion(t, QUESTION_APPLICATION, [
        ['application-oui', QUESTION_APPLICATION.oui], ['application-non', QUESTION_APPLICATION.non],
      ]));
    case 'numero_application':
      return etape('numero_application', laQuestion(t, QUESTION_NUMERO_APPLICATION, [
        ['numero-application-oui', QUESTION_NUMERO_APPLICATION.oui], ['numero-application-non', QUESTION_NUMERO_APPLICATION.non],
      ]));
    case 'meme_numero':
      return etape('meme_numero', laQuestion(t, QUESTION_MEME_NUMERO, [
        ['meme-numero-oui', QUESTION_MEME_NUMERO.oui], ['meme-numero-non', QUESTION_MEME_NUMERO.non],
      ]));
    case 'coexistence':
      return etape('coexistence', null, ['fenetre-coexistence']);
    case 'deploiement':
      return etape('deploiement', laQuestion(t, QUESTION_DEPLOIEMENT, [
        ['deploiement-application', titreApplication(e.variante)], ['deploiement-api', QUESTION_DEPLOIEMENT.api.titre],
      ]));
    case 'fournir':
      if (e.fournir === null) {
        return etape('fournir', laQuestion(t, QUESTION_FOURNIR, [['fournir-oui', QUESTION_FOURNIR.oui], ['fournir-non', QUESTION_FOURNIR.non]]));
      }
      return etape('fournir', null, e.fournir === 'oui' ? ['choix-fourni-application'] : ['fenetre-coexistence']);
    case 'numero_api':
      if (e.numero === null) {
        return etape('numero_api', laQuestion(t, QUESTION_NUMERO, [['numero-oui', QUESTION_NUMERO.oui], ['numero-non', QUESTION_NUMERO.non]]));
      }
      return etape('numero_api', null, e.numero === 'oui' ? issueApi(true) : ['choix-issue-fourni']);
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

/** Le texte qu'un élément de la page affiche, ses lignes séparées par « / », ou une chaîne vide s'il n'y est pas. */
export function texteAffiche(testid: string): string {
  const el = document.querySelector(`[data-testid="${CSS.escape(testid)}"]`);
  if (!(el instanceof HTMLElement)) return '';
  return (el.innerText || el.textContent || '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l !== '').join(' / ');
}

/** La carte « application » de la question du déploiement : un 2e compte, pour qui a déjà un autre numéro dans l'application. */
function titreApplication(variante: VarianteDeploiementNumero): Texte {
  return variante === 'second' ? DEPLOIEMENT_SECOND.titre : QUESTION_DEPLOIEMENT.application.titre;
}
