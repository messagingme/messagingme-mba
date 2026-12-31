import { besoinsDe, guidePourUneIa, SUJET_METHODE, sujetsDuGuide } from '../csm/consigne';
import { OUTILS, type DepsMcp, type OutilMcp } from './outils';
import { BlocsMcp, RefusOutil } from './saisie';
import type { ContexteMcp } from './serveur';

/**
 * LE SAVOIR-FAIRE DU CSM POUR TOUTE IA BRANCHÉE AU SERVEUR (2026-12-31, plan `2026-12-31-savoir-faire-pour-toute-ia`).
 *
 * Une IA sans le plugin de Claude Code a les outils, pas la méthode : ni la compétence `accompagner`, ni ses recettes. Cet
 * outil les lui rend, sujet par sujet, depuis la source unique du CSM (`guidePourUneIa`, `src/csm/consigne.ts`).
 *
 * 🔴 FERMÉ, ET HORS DU CATALOGUE TANT QU'IL L'EST. La relecture du plugin par OpenAI court : pour un espace hors de
 * l'interrupteur, `/mcp` répond exactement comme avant (`avecLeGuide` rend alors le contexte tel quel). Il n'entre donc ni
 * dans `OUTILS` ni dans `CATALOGUE_MCP`, que la documentation, les tarifs et le plugin lisent ; son ouverture l'y mettra.
 *
 * 🔴 UN CLIENT D'OPENAI LIT LA VARIANTE SANS VENTE (lot 2) : ni formule, ni prix, aucun outil qui vend, comme tout ce que
 * ChatGPT et Codex reçoivent (`./openai.ts`, règle 5.1 de leur annuaire). À la place, chaque niveau dit s'il est compris dans
 * la formule de l'espace. `tests/mcp-guide.test.ts` relit chaque sujet rendu.
 */
export const NOM_DU_GUIDE = 'get_playbook';

/** L'interrupteur : l'espace reçoit-il le guide ? */
export interface DepsGuideMcp { ouvertA(tenantId: string): boolean }

/**
 * Ce que chaque besoin veut dire, en anglais, pour une IA qui choisit un sujet sans lire le français. 🔴 Un besoin ajouté
 * au catalogue reçoit sa glose ici : `tests/mcp-guide.test.ts` le refuse sinon, et sa recette ne serait jamais lue.
 */
export const GLOSES_DES_BESOINS: Readonly<Record<string, string>> = {
  agenda: 'appointment booking',
  qualification_leads: 'lead qualification',
  relance_devis_panier: 'quote or abandoned cart follow-up',
  rappel_rendez_vous: 'appointment reminders',
  repondeur_hors_horaires: 'after-hours responder',
  boutique_shopify: 'starting with a Shopify store',
  donnees_du_client: 'answers that use the customer’s record or CRM',
  campagne: 'a campaign from start to finish',
  parcours_conversation: 'a conversation flow',
};

const SUJETS = sujetsDuGuide();
/** La fonction de l'offre que chaque outil exige, pour dire si un niveau est compris dans la formule d'un espace. */
const FONCTION_DE = new Map(OUTILS.map((o) => [o.nom, o.fonction]));

const DESCRIPTION = 'Returns the playbook of the Messaging Me Customer Success team, written for an AI that drives this workspace: '
  + 'how to turn what a business asks for into something that runs on WhatsApp. Without topic, the method (reading the '
  + 'workspace, the interview step by step, building in draft, testing, the go-live button that the person clicks) and the '
  + 'index of the recipes. With a topic, one text in full: a recipe (its discovery questions, its levels of solution with '
  + 'their prerequisites and plan, what goes live on approval, how to test, a ready-made scenario to adapt), the need sheet '
  + 'format, how the tools the business already has plug in, or the WhatsApp rules. The starting point before building '
  + `anything for a need: ${besoinsDe().map((b) => GLOSES_DES_BESOINS[b.id] ?? b.titre).join(', ')}. `
  + 'The texts are in French, whatever the language of the conversation. Read-only: nothing is written.';

const DESCRIPTION_DU_SUJET = `Which text to return; absent: ${SUJET_METHODE} (the method and the index). `
  + `${besoinsDe().map((b) => `besoins/${b.id}: ${GLOSES_DES_BESOINS[b.id] ?? b.titre}`).join('; ')}. `
  + 'fiche-besoin: the need sheet format. outils-du-client: the rules for the tools the business already has, then one '
  + 'family of tools under outils-du-client/agenda, boutique, crm, devis or formulaire, and outils-du-client/passerelles '
  + '(Make, n8n, Zapier, Power Automate). regles-whatsapp: the 24-hour window, templates, consent and STOP, quality and '
  + 'limits, received media, what Meta bills.';

export const OUTIL_GUIDE: OutilMcp = {
  nom: NOM_DU_GUIDE,
  // Ouvert à toutes les offres : c'est par leur IA que les espaces Free travaillent, et la recette dit l'offre de chaque niveau.
  fonction: null,
  scope: 'mcp:read',
  annotations: { title: 'Read the Messaging Me playbook', readOnlyHint: true, openWorldHint: false },
  description: DESCRIPTION,
  entree: {
    type: 'object',
    properties: { topic: { type: 'string', enum: SUJETS, description: DESCRIPTION_DU_SUJET } },
    additionalProperties: false,
  },
  async executer(deps, tenantId, args, _personne, _via, appelant) {
    const sujet = args.topic === undefined || args.topic === null ? SUJET_METHODE : args.topic;
    if (typeof sujet !== 'string' || !SUJETS.includes(sujet)) {
      throw new RefusOutil(`paramètre « topic » inconnu : un des sujets annoncés (${SUJETS.join(', ')})`, 'invalid_args');
    }
    // Un client d'OpenAI : la variante sans vente, et ce que la formule de l'espace comprend, par la MÊME règle que le refus
    // d'offre du serveur (`traiterMessage`) : la fonction de l'outil est dans les droits, ou l'outil n'en exige pas.
    const droits = appelant?.sansVente === true ? (await deps.offres.offreDe(tenantId)).droits : null;
    const formule = droits === null ? undefined : {
      comprend: (outils: readonly string[]) => outils.every((nom) => { const f = FONCTION_DE.get(nom) ?? null; return f === null || droits.fonctions.has(f); }),
    };
    // Les prix se lisent dans la devise de l'espace ; illisible, l'euro, comme le plugin. Seuls la méthode et les recettes en
    // portent, et jamais la variante sans vente : la vue de l'offre (plusieurs lectures) ne se paie que pour eux.
    const avecPrix = formule === undefined && (sujet === SUJET_METHODE || sujet.startsWith('besoins/'));
    const devise = avecPrix ? (await deps.offre.vue(tenantId).catch(() => null))?.devise.code : undefined;
    const texte = guidePourUneIa(sujet, { devise, voit: appelant === undefined ? undefined : (nom) => appelant.voit(nom), formule });
    if (texte === null) throw new RefusOutil(`sujet sans texte : ${sujet}`, 'invalid_args');
    // Du texte, tel quel : sérialisé en JSON, ses 20 000 caractères arriveraient sur une ligne, guillemets échappés.
    return new BlocsMcp([{ type: 'text', text: texte }]);
  },
};

/** Ce qu'`initialize` ajoute aux instructions d'un espace ouvert : par où commence un besoin. */
export const INSTRUCTION_DU_GUIDE = `To build something for a need of the business (a campaign, reminders, lead qualification, a `
  + `follow-up, an after-hours responder), ${NOM_DU_GUIDE} is the starting point: it returns the method, then the recipe of `
  + 'the need, with the questions to settle before anything is built.';

/**
 * Le guide est-il servi à cet appel ? Jamais au CSM de la console (il a ses propres lectures), ni dans le catalogue d'une
 * agence, ni à l'espace d'une agence ou d'un de ses marchands, dont la marque ne doit pas lire nos formules. Un client
 * d'OpenAI le reçoit, dans sa variante sans vente (`executer`). Une lecture qui lève (l'offre, ou l'interrupteur d'un montage
 * qui ne le porte pas) le tait : l'ouverture d'une session ne tient pas à lui. ⚠️ En production, `OffresEnCache` ne lève pas : une offre illisible y revient sans agence,
 * donc l'espace d'une agence recevrait le guide le temps de la panne. Sans effet tant que l'interrupteur n'en contient
 * aucun (`todo.md`) ; à fermer avant l'ouverture.
 */
export async function guideOuvert(deps: Pick<DepsMcp, 'guide' | 'offres'>, ctx: ContexteMcp): Promise<boolean> {
  if (ctx.outils !== undefined || ctx.via === 'csm') return false;
  // Tout ce qui lève ferme, lecture de l'interrupteur comprise : cette porte est franchie à chaque message de `/mcp`, pour
  // tous les espaces, et elle ne doit jamais faire tomber un appel qui ne la concerne pas.
  return Promise.resolve()
    .then(async () => deps.guide.ouvertA(ctx.tenantId) && (await deps.offres.offreDe(ctx.tenantId)).agence == null)
    .catch(() => false);
}

/** Le contexte de l'appel, avec le guide dans son catalogue quand il lui est ouvert ; sinon, tel quel. */
export async function avecLeGuide(deps: Pick<DepsMcp, 'guide' | 'offres'>, ctx: ContexteMcp): Promise<ContexteMcp> {
  return (await guideOuvert(deps, ctx)) ? { ...ctx, outils: [...OUTILS, OUTIL_GUIDE] } : ctx;
}
