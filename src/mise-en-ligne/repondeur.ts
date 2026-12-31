import type { ResultatAction } from '../../web/lib/partage/mise-en-ligne';
import { canonique } from '../campaign/confirmation';
import { refus, type Issue } from '../lib/issue';
import { sha256Hex } from '../lib/signature';
import { agentDeMetaConfigurable, EtatMetaIllisible } from '../mba/activation';
import type { Fonction } from '../offres/offres';
import { refusFonction } from '../offres/refus';
import { modeEffectif, sousLOffre, type ModeRepondeur, type ReglageDuRepondeur } from '../repondeur/mode';
import {
  MBA_NON_CONFIGURE, META_INDISPONIBLE, SCENARIO_INTROUVABLE, choisirRepondeur, dejaEnVigueur, jugerChoix, memeReglage, type DepsReglageRepondeur,
} from '../repondeur/reglage';
import type { ChoixRepondeurEcrit } from '../settings/store.pg';
import { sansDisposition } from '../workflow/graph';
import { ceQuiPart, type DepsCeQuiPart } from './ce-qui-part';
import { nomSur } from './envois';

/**
 * QUI RÉPOND AU CLIENT, AU OUI D'UN ADMINISTRATEUR (lot 2 du CSM virtuel, B1, plan
 * `docs/superpowers/plans/2026-12-07-csm-lot2-corrections-essai-353.md`, décision de Julien du 2026-12-07). Depuis Claude,
 * désigner un répondeur qui fait parler un robot (un agent IA, un scénario, l'agent de Meta) se PRÉPARE :
 * `set_default_responder` garde une mise en ligne `configuration_repondeur`, seule dans son oui, et rien ne change avant le
 * clic d'un administrateur sur la page du oui, qui montre un récapitulatif écrit ici (qui répond, à quels messages, ce que
 * devient l'équipe, ce qu'il advient de l'agent de Meta). L'équipe et l'application de l'espace restent directes, comme
 * éteindre une automation ; la console aussi, dont le geste est déjà celui d'un administrateur.
 *  - Le relevé (`releverRepondeur`) passe par les MÊMES contrôles que la carte de l'Accueil (`jugerChoix`), plus l'agent de
 *    Meta configurable quand le clic l'allumerait : une question posée à Meta, dont la panne est un 503 (au clic, le bouton
 *    reste valable). Il garde le réglage en vigueur, qui répond aujourd'hui, l'empreinte du graphe en ligne d'un scénario et
 *    ce qu'il fait partir hors de WhatsApp : tout entre dans l'empreinte, un répondeur changé depuis rend le clic caduc.
 *  - L'exécution (`executerRepondeur`) dit « branché » quand le réglage montré est déjà en place (une reprise), rejoue le
 *    relevé, puis écrit par `choisirRepondeur`, au nom de l'administrateur qui clique. 🔴 Une PANNE (Meta illisible ou
 *    injoignable) LÈVE et laisse le oui reprenable ; un refus le clôt (leçon de la livraison 7.5 du lot 7).
 *  - Une nouvelle préparation qui règle le répondeur remplace les boutons encore ouverts qui le réglaient, celui de
 *    `propose_go_live` (action `repondeur`) compris : l'espace n'a qu'un répondeur (`remplacerProposees`).
 */

/** Ce que `set_default_responder` prépare : un robot qui répondra aux clients. */
export type ChoixRobot =
  | { mode: 'agent'; agentId: string }
  | { mode: 'scenario'; workflowId: string; delaiS?: number }
  | { mode: 'mba' };

/** Ce que le clic écrira, entier : le délai d'un scénario est résolu à la préparation (le délai en vigueur, s'il manque). */
export type ChoixRobotEcrit =
  | { mode: 'agent'; agentId: string }
  | { mode: 'scenario'; workflowId: string; delaiS: number }
  | { mode: 'mba' };

export interface DemandeRepondeur { type: 'configuration_repondeur'; choix: ChoixRobot }

/**
 * Ce qui est gardé, montré, et relu au clic. `nom` : la cible, nommée comme la page la dit ; `avant` : le réglage écrit en
 * vigueur, et `aujourdhui` qui répond vraiment (le mode qui s'applique, sous l'offre) ; `allumeMba` : le clic allume l'agent
 * de Meta ; `quitteMba` : il quitte le mode `mba`, dont la liste se vide ; `enLigne` et `tiers` : l'empreinte du graphe en
 * ligne d'un scénario (republié depuis, le clic est refusé) et ce qu'il fait partir hors de WhatsApp (`null` et vide
 * ailleurs). 🔴 Aucune donnée de contact (0316) : des identifiants, des noms de cibles, des empreintes.
 */
export interface RepondeurGarde {
  type: 'configuration_repondeur';
  nom: string;
  choix: ChoixRobotEcrit;
  avant: {
    mode: ModeRepondeur; agentId: string | null; workflowId: string | null; adresseId: string | null; delaiS: number; mbaAllume: boolean;
  };
  aujourdhui: string;
  allumeMba: boolean;
  quitteMba: boolean;
  enLigne: string | null;
  tiers: string[];
}

/** À qui répond un robot désigné : les mots de la carte de l'Accueil (« Qui répond au client »). */
const A_QUI = 'à chaque nouveau contact, et à tout message que ni un scénario, ni un mot-clé, ni un membre de l’équipe ne tient';
const POUR_QUI = 'pour chaque nouveau contact, et pour tout message que ni un scénario, ni un mot-clé, ni un membre de l’équipe ne tient';

/**
 * Quitter le mode `mba` vide la liste de l'agent de Meta (leçon de la livraison 7.3 du lot 7) : la page le dit avant le
 * clic, avec les mots de la confirmation de l'Accueil (`confirmationQuitterMba`, `web/lib/repondeur.ts`).
 */
export const QUITTE_MBA = 'L’agent de Meta cesse de répondre aux conversations qu’il tient : ses contacts sont retirés de sa liste. '
  + 'Allumé, il reste disponible pour le bloc « Envoyer au MBA » de vos scénarios et pour les campagnes qui le choisissent.';

const MODIFIE = 'qui répond au client, ou ce qui vous a été montré, a changé depuis votre clic : ce bouton n’a rien fait. '
  + 'Demandez à votre IA un nouveau bouton.';

/** Un délai en heures, dit en jours au-delà de deux jours ronds : « 24 heures », « 3 jours ». */
export const heures = (s: number): string => {
  const h = s / 3600;
  return h >= 48 && h % 24 === 0 ? `${h / 24} jours` : `${h} heure${h > 1 ? 's' : ''}`;
};

const majuscule = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Qui répond au client aujourd'hui, en mots : le mode qui S'APPLIQUE sous l'offre de l'espace (`sousLOffre`,
 * `modeEffectif`), pas celui qui est écrit. Le récapitulatif dit ce que le clic remplace.
 */
export async function quiRepond(
  deps: DepsReglageRepondeur, tenant: string, r: ReglageDuRepondeur, fonctions: ReadonlySet<Fonction>,
): Promise<string> {
  const effectif = sousLOffre(r, fonctions);
  switch (modeEffectif(effectif)) {
    case 'agent': {
      const a = effectif.repondeurAgentId === null ? null : await deps.agents.complet(tenant, effectif.repondeurAgentId);
      return a ? `l’agent IA ${nomSur(a.label)}` : 'un agent IA';
    }
    case 'scenario': {
      const wf = effectif.repondeurWorkflowId === null ? null : await deps.scenarios.getById(effectif.repondeurWorkflowId, tenant);
      return wf && wf.rayon === 'general' ? `le scénario ${nomSur(wf.name)}` : 'un scénario';
    }
    case 'mba': return 'l’agent de Meta';
    case 'application': return 'votre application';
    case 'equipe': return 'l’équipe';
  }
}

/** Le réglage d'un robot, ou `null` pour l'équipe et l'application, qui se règlent directement et ne se préparent pas. */
function robotDe(e: ChoixRepondeurEcrit): ChoixRobotEcrit | null {
  switch (e.mode) {
    case 'agent': return { mode: 'agent', agentId: e.agentId };
    case 'scenario': return { mode: 'scenario', workflowId: e.workflowId, delaiS: e.delaiS };
    case 'mba': return { mode: 'mba' };
    case 'equipe':
    case 'application':
      return null;
  }
}

/**
 * Relit ce que le clic ferait, sans rien écrire : la préparation, le clic (`accepter`) et l'exécution (rejoué) passent par
 * lui. Refuse ce que la carte de l'Accueil refuse (`jugerChoix`), l'offre qui ne porte pas le mode (402), un réglage déjà en
 * place (409, rien à montrer) et un agent de Meta qui ne peut pas s'allumer (422) ; une question à Meta qui n'aboutit pas
 * rend un 503.
 */
export async function releverRepondeur(
  deps: DepsReglageRepondeur, tenant: string, fonctions: ReadonlySet<Fonction>, choix: ChoixRobot, tiers: DepsCeQuiPart,
): Promise<Issue<RepondeurGarde>> {
  // L'offre d'abord, comme `choisirRepondeur` (le gel au retour en Base) : relue au clic aussi (`fonctionDe`).
  if (choix.mode === 'mba' && !fonctions.has('agent_meta')) return refusFonction('agent_meta');
  if (choix.mode === 'scenario' && !fonctions.has('scenarios')) return refusFonction('scenarios');
  const r = await deps.reglages.get(tenant);
  // 🔴 Les MÊMES contrôles que la carte de l'Accueil : la cible existe dans l'espace, et peut répondre.
  const juge = await jugerChoix(deps, tenant, choix, r);
  if (!juge.ok) return juge;
  const ecrit = robotDe(juge.valeur.ecrit);
  if (ecrit === null) return refus(400, 'seul un robot qui répond au client se prépare : l’équipe et votre application se règlent directement');
  const nom = ecrit.mode === 'mba' ? 'l’agent de Meta' : `${ecrit.mode === 'agent' ? 'l’agent IA' : 'le scénario'} ${nomSur(juge.valeur.nom ?? '')}`;
  // Le réglage ENTIER que le choix écrirait (un agent garde la plage en vigueur), pas sa forme gardée, qui n'en porte pas.
  if (memeReglage(r, juge.valeur.ecrit)) return refus(409, `${nom} répond déjà au client : rien à changer`);
  const allumeMba = ecrit.mode === 'mba' && !r.mbaEnabled;
  if (allumeMba) {
    // Le clic l'allumerait : il doit être configurable (un numéro, et Meta l'a ouvert dessus). Une question qui n'aboutit
    // pas n'est pas un « non » de Meta : un 503 (le bouton reste valable au clic, le relevé rejoué lève).
    try {
      if (!(await agentDeMetaConfigurable(deps.activation, tenant))) return refus(422, MBA_NON_CONFIGURE);
    } catch (err) {
      if (err instanceof EtatMetaIllisible) return refus(503, 'l’état de l’agent de Meta n’a pas pu être lu chez Meta');
      throw err;
    }
  }
  let enLigne: string | null = null;
  let parti: string[] = [];
  if (ecrit.mode === 'scenario') {
    const wf = await deps.scenarios.getById(ecrit.workflowId, tenant);
    // Le Builder seul, comme `jugerChoix` : un scénario d'un autre rayon est un inconnu.
    if (!wf || wf.rayon !== 'general') return refus(404, SCENARIO_INTROUVABLE);
    // Le graphe qui jouera, sans la disposition de ses blocs (déplacer un bloc ne rend pas le clic caduc), et ce qu'il fait
    // partir vers un tiers, nommé comme à sa publication (7g-8).
    enLigne = sha256Hex(canonique(sansDisposition(wf.graph)));
    parti = await ceQuiPart(tiers, tenant, wf.graph);
  }
  return {
    ok: true,
    valeur: {
      type: 'configuration_repondeur', nom, choix: ecrit,
      avant: {
        mode: r.repondeurMode, agentId: r.repondeurAgentId, workflowId: r.repondeurWorkflowId, adresseId: r.repondeurAdresseId,
        delaiS: r.repondeurDelaiScenarioS, mbaAllume: r.mbaEnabled,
      },
      aujourdhui: await quiRepond(deps, tenant, r, fonctions),
      allumeMba,
      quitteMba: r.repondeurMode === 'mba' && ecrit.mode !== 'mba',
      enLigne,
      tiers: parti,
    },
  };
}

/** Le bouton nomme l'effet (décision du 24 novembre) ; la cible est dans le récapitulatif, son nom dépasserait la borne du libellé. */
export function libelleRepondeur(g: RepondeurGarde): string {
  switch (g.choix.mode) {
    case 'agent': return 'Faire répondre l’agent IA';
    case 'scenario': return 'Faire répondre le scénario';
    case 'mba': return g.allumeMba ? 'Allumer l’agent de Meta et le faire répondre' : 'Faire répondre l’agent de Meta';
  }
}

/** Ce que la page montre au-dessus du bouton : qui répond, à quels messages, ce que devient l'équipe, et l'agent de Meta. */
export function recapitulatifRepondeur(g: RepondeurGarde): string[] {
  const lignes: string[] = [];
  switch (g.choix.mode) {
    case 'agent':
      lignes.push(
        `${majuscule(g.nom)} répond au client dès votre clic : ${A_QUI}. Il répond seul, sans relecture.`,
        'L’équipe garde les conversations qu’elle tient, et reçoit dans « À traiter » celles que l’agent lui passe : un '
          + 'transfert demandé, une question sans réponse dans sa base de connaissance, un plafond atteint.',
      );
      break;
    case 'scenario':
      lignes.push(
        `${majuscule(g.nom)} répond au client dès votre clic : il démarre ${POUR_QUI}, au plus une fois toutes les `
          + `${heures(g.choix.delaiS)} par contact. Il répond seul, sans relecture.`,
        'Entre deux départs pour un même contact, ses messages vont à l’équipe, dans « À traiter ».',
        ...(g.tiers.length > 0 ? [`Il fait partir hors de WhatsApp ${g.tiers.join(' ; ')}.`] : []),
      );
      break;
    case 'mba':
      lignes.push(
        `${g.allumeMba ? 'L’agent de Meta s’allume chez Meta dès votre clic, et répond au client' : 'L’agent de Meta, déjà allumé, répond au client dès votre clic'} : `
          + 'à toute personne qui écrit au numéro, même un inconnu. Il répond seul, sans relecture.',
        'Pour que les réponses à vos modèles reviennent à vos scénarios, le routage des conversations de Meta Business '
          + 'Suite doit les adresser à Messaging Me (la fiche d’aide du répondeur de Meta le montre).',
      );
      break;
  }
  lignes.push(`Aujourd’hui, c’est ${g.aujourdhui} qui répond.`);
  if (g.quitteMba) lignes.push(QUITTE_MBA);
  lignes.push('Ce réglage se change à tout moment dans « Qui répond au client », sur l’Accueil de la console.');
  return lignes;
}

/**
 * Écrit le répondeur montré, par `choisirRepondeur`, au nom de l'administrateur qui clique. 🔴 Rejouable sans double effet :
 * déjà en place, « branché » sans rien réécrire (l'exécution coupée l'a écrit, ou l'Accueil depuis) ; sinon le relevé
 * REJOUÉ (une reprise ne repasse pas par celui du clic), et rien n'est écrit sur un état qui n'est plus celui montré. Une
 * PANNE (Meta illisible ou injoignable, au relevé comme à l'allumage) lève : le oui reste accepté, un clic le reprend.
 */
export async function executerRepondeur(
  deps: DepsReglageRepondeur, tenant: string, g: RepondeurGarde, auteur: { auth: { userId: string } }, tiers: DepsCeQuiPart,
): Promise<ResultatAction> {
  // `dejaEnVigueur` : le choix gardé d'un agent ne porte pas de plage (elle ne se prépare pas depuis Claude), celle en vigueur vaut.
  if (dejaEnVigueur(await deps.reglages.get(tenant), g.choix)) return { ok: true, etat: 'branche' };
  const fonctions = (await deps.offres.offreDe(tenant)).droits.fonctions;
  const releve = await releverRepondeur(deps, tenant, fonctions, g.choix, tiers);
  if (!releve.ok && releve.statut === 503) throw new Error(`qui répond au client n’a pas pu être relu : ${releve.erreur}`);
  if (!releve.ok || canonique(releve.valeur) !== canonique(g)) return { ok: false, code: 'modifiee', message: MODIFIE };
  const r = await choisirRepondeur(deps, tenant, g.choix, { userId: auteur.auth.userId, origine: 'mcp' });
  if (r.ok) return { ok: true, etat: 'branche' };
  const code = typeof r.details?.code === 'string' ? r.details.code : `refus_${r.statut}`;
  if (code === META_INDISPONIBLE) throw new Error(`l’agent de Meta n’a pas pu être allumé : ${r.erreur}`);
  return { ok: false, code, message: r.erreur };
}
