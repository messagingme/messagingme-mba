import type { AgentComplet } from '../agent/agent-store';
import type { AuteurModification } from '../agent/gestion';
import {
  agentDeMetaConfigurable, appliquerActivation, EtatMetaIllisible, MetaARefuse, type ActivationDeps, type ResultatActivation,
} from '../mba/activation';
import type { ListeDeLAgent } from '../mba/liste';
import type { HistoriqueStore } from '../reglages/historique';
import type { ControleDuFil } from '../inbox/fil';
import type { ChoixRepondeurEcrit } from '../settings/store.pg';
import type { WorkflowResumeRow, WorkflowRow } from '../workflow/store.pg';
import { estUuid } from '../http/scope';
import { refus, type Issue } from '../lib/issue';
import { journaliser } from '../lib/journal';
import {
  DELAI_SCENARIO_MAX_S, DELAI_SCENARIO_MIN_S, PLAGE_AGENT_DEFAUT, modeEffectif, plageEcrite, reglagesSousLOffre, sousLOffre,
  type ModeRepondeur, type PlageAgent, type ReglageDuRepondeur,
} from './mode';
import type { SourceOffres } from '../offres/offre.pg';
import { refusFonction } from '../offres/refus';
import type { Rayon } from '../workflow/rayon';

/**
 * LE RÉGLAGE « QUI RÉPOND AU CLIENT » (RC6, plan `docs/superpowers/plans/2026-10-06-rc6-qui-repond.md`, A2 ; le lot 5
 * en posait la première moitié, `docs/superpowers/specs/2026-10-04-repondeur-par-defaut-design.md`). Quatre modes
 * (`src/repondeur/mode.ts`), et ce module est leur SEUL écrivain, pour ses deux portes : la carte de l'Accueil
 * (`PUT /tenants/:tenantId/repondeur`) et l'outil MCP `set_default_responder`.
 * 🔴 Depuis Claude, un robot (agent IA, scénario, agent de Meta) ne s'écrit qu'au clic d'un administrateur sur la page du
 * oui (B1, `src/mise-en-ligne/repondeur.ts`), qui appelle `choisirRepondeur` à son tour ; l'équipe et l'application restent
 * directes. La console, elle, est déjà le geste d'un administrateur.
 *
 * Ce que chaque choix fait, dans cet ordre, et rien d'écrit sur un refus :
 *  - `mba` : l'agent de Meta doit être configurable (un numéro, et Meta l'a ouvert sur ce numéro) ; éteint, il est
 *    allumé par le chemin de l'Accueil (`appliquerActivation(true)`, Meta d'abord, puis le drapeau).
 *  - `agent` : un agent ACTIF de l'espace, et le modèle configuré sur l'instance (les règles du lot 5). 🔴 Il n'éteint
 *    PLUS l'agent de Meta : allumé, celui-ci reste disponible, en veille (la contrainte d'une seule voix est levée).
 *  - `scenario` : un scénario PUBLIÉ de l'espace (le magasin cache le scénario système), et un délai de 1 h à 30 jours.
 *  - `equipe` : rien à vérifier.
 *  - `application` (lot 12, livraison B) : une adresse ACTIVE de webhooks sortants de l'espace, désignée pour recevoir
 *    `conversation.needs_reply`.
 * Puis le réglage s'écrit, EN PREMIER parmi les effets : une fois écrit, la remise ne confie plus rien à l'agent de
 * Meta. Puis, si l'espace QUITTE le mode `mba`, les contacts qu'il tenait sont retirés de sa liste (`toutRetirer`) et
 * les fils que notre colonne lui donnait reviennent aux robots (`reprendreLesFilsDeMeta`) : sans eux, il continuerait
 * de parler aux contacts de sa liste. Dans l'ordre inverse, une remise passée entre le retrait et l'écriture lirait
 * encore le mode `mba` et remettrait le contact sur la liste. Enfin la ligne `repondeur` de l'historique.
 */

/** Le réglage en vigueur, tel que le choix le lit : le mode et ses cibles, le délai du scénario, la plage de l'agent. */
export type ReglageEnVigueur = ReglageDuRepondeur & { repondeurDelaiScenarioS: number; repondeurAgentPlage: PlageAgent };

/** Ce que demande la personne qui règle. `delaiS` absent : le délai déjà réglé (24 h pour un espace qui n'en a pas). */
export type ChoixRepondeur =
  | { mode: 'mba' }
  // `plage` absente : celle en vigueur si l'espace est déjà en mode `agent`, sinon « toujours » (`plageEcrite`).
  | { mode: 'agent'; agentId: string; plage?: PlageAgent }
  | { mode: 'scenario'; workflowId: string; delaiS?: number }
  | { mode: 'equipe' }
  | { mode: 'application'; adresseId: string };

export interface DepsReglageRepondeur {
  /** La fiche, scopée espace : `null` = inconnu (supprimé, ou d'un autre espace). */
  agents: { complet(tenantId: string, id: string): Promise<Pick<AgentComplet, 'id' | 'label' | 'status'> | null> };
  /**
   * Les scénarios, scopés espace, système exclu (`PgWorkflowStore`) : `getById` rend `null` pour un inconnu ici ;
   * `listResume` sert la liste des scénarios publiés de la carte (`nodeCount` : les blocs du graphe EN LIGNE).
   */
  scenarios: {
    getById(id: string, tenantId: string): Promise<Pick<WorkflowRow, 'id' | 'name' | 'graph' | 'rayon'> | null>;
    listResume(tenantId: string, rayon: Rayon): Promise<Array<Pick<WorkflowResumeRow, 'id' | 'name' | 'nodeCount'>>>;
  };
  reglages: {
    get(tenantId: string): Promise<ReglageEnVigueur>;
    setRepondeur(tenantId: string, choix: ChoixRepondeurEcrit): Promise<void>;
  };
  /**
   * Le modèle est-il configuré sur cette instance (`AI_GATEWAY_API_KEY`) ? Sans lui, la file des tours d'agent n'est
   * pas consommée : un agent répondeur laisserait chaque contact muet derrière un parcours qui attend pour toujours.
   */
  gatewayDisponible: boolean;
  /**
   * L'allumage et l'éligibilité de l'agent de Meta, par le chemin de l'Accueil (`activationPour`, `src/http/mba.ts`) :
   * une seconde construction écrirait un jour chez Meta autrement que l'interrupteur.
   */
  activation: ActivationDeps;
  /** La liste de l'agent de Meta (`src/mba/liste.ts`), le seul module qui la touche. */
  liste: Pick<ListeDeLAgent, 'toutRetirer'>;
  /** Les adresses de webhooks sortants de l'espace (lot 12), scopées espace : la cible du mode `application`. */
  adresses: { lire(tenantId: string, id: string): Promise<{ id: string; url: string; active: boolean } | null>;
    lister(tenantId: string): Promise<Array<{ id: string; url: string; active: boolean }>> };
  /** L'historique des réglages : le changement de répondeur y laisse sa ligne, avec son auteur et sa porte. */
  historique: Pick<HistoriqueStore, 'ecrire'>;
  /** Le contrôle du fil (`src/inbox/fil.ts`), le seul qui écrit le détenteur d'une conversation. */
  fils: Pick<ControleDuFil, 'reprendreLesFilsDeMeta'>;
  /**
   * L'offre de l'espace (lot 6, B2a) : en Base, l'agent de Meta et le scénario répondeur sont gelés. Le choix les refuse
   * (402), la lecture les montre sous l'offre (`sousLOffre`).
   */
  offres: SourceOffres;
}

/** Ce que le geste a fait, rendu tel quel à l'écran et à l'outil MCP. */
export interface ReglageRepondeur {
  mode: ModeRepondeur;
  agentId: string | null;
  workflowId: string | null;
  adresseId: string | null;
  delaiS: number;
  /** La plage de l'agent répondeur (0401) ; `null` hors du mode `agent`. */
  agentPlage: PlageAgent | null;
  /** Ce geste vient d'allumer l'agent de Meta (mode `mba` choisi alors qu'il était éteint). */
  agentDeMetaAllume: boolean;
  /**
   * Les contacts retirés de la liste de l'agent de Meta, et ceux que Meta a refusé de retirer (ils y restent), quand
   * l'espace a quitté le mode `mba`. Zéro sinon.
   */
  liste: { retires: number; refuses: number };
}

const AGENT_INTROUVABLE = 'agent introuvable';
export const SCENARIO_INTROUVABLE = 'scénario introuvable';
const ADRESSE_INTROUVABLE = 'adresse de webhook sortant introuvable';
const ADRESSE_EN_PAUSE = 'seule une adresse active peut recevoir les messages : réactivez-la d’abord (Developers > Webhooks sortants).';
const ADRESSE_HORS_OFFRE = 'cette adresse dépasse le nombre d’adresses de votre offre : elle ne reçoit plus rien. Désignez l’une des premières, ou passez à l’offre supérieure.';

/**
 * Les adresses qui REÇOIVENT : actives, et dans la limite de l'offre, les plus anciennes d'abord (le gel par rang de
 * l'envoi, `RANG_SQL`). `lister` rend l'ordre `cree_le, id`, le même. Une adresse gelée ne se désigne pas : la demande
 * la jugerait indisponible et passerait chaque message à l'équipe.
 */
function adressesQuiRecoivent<A extends { active: boolean }>(adresses: readonly A[], limite: number | null): A[] {
  const actives = adresses.filter((a) => a.active);
  return limite === null ? actives : actives.slice(0, limite);
}
const PAS_DE_MODELE = 'les agents IA ne peuvent pas répondre sur cette instance (aucun modèle configuré) : choisissez un autre répondeur.';
const PAS_ACTIF = 'seul un agent actif peut répondre au client : activez-le d’abord.';
const PAS_PUBLIE = 'seul un scénario publié peut répondre au client : publiez-le d’abord.';
export const MBA_NON_CONFIGURE = 'l’agent de Meta n’est pas disponible sur cet espace : reliez un numéro WhatsApp et configurez l’agent d’abord.';
const DELAI_HORS_BORNES = `le délai du scénario va de ${DELAI_SCENARIO_MIN_S / 3600} h à ${DELAI_SCENARIO_MAX_S / 86400} jours.`;
const ILLISIBLE = 'L’état de l’agent de Meta n’a pas pu être lu. Rien n’a été changé, réessayez dans un instant.';
const META_REFUSE = 'Meta a refusé d’allumer son agent. Rien n’a été changé de notre côté.';
const META_INJOIGNABLE = 'Meta n’a pas répondu à l’allumage de son agent (injoignable, ou une panne passagère). Rien n’a été changé, réessayez dans un instant.';
/**
 * Le code d'un refus dû à Meta illisible ou injoignable à l'allumage (`details.code`) : rien n'est écrit, et ce n'est pas un
 * « non » de Meta. Le oui d'un administrateur (B1, `src/mise-en-ligne/repondeur.ts`) y lit une PANNE, qui laisse son bouton
 * reprenable, là où un refus (`meta_refuse`, une cible qui ne peut plus répondre) le clôt.
 */
export const META_INDISPONIBLE = 'meta_indisponible';

/**
 * Ce que la carte « Qui répond au client » de l'Accueil lit, en un appel (`GET /tenants/:tenantId/repondeur`).
 * `mode` est le mode ÉCRIT, `modeEffectif` celui qui s'applique : quand ils diffèrent, la cible a disparu (agent
 * désactivé ou supprimé, scénario supprimé, agent de Meta éteint) et l'écran le dit.
 */
export interface EtatRepondeur {
  mode: ModeRepondeur;
  modeEffectif: ModeRepondeur;
  agentId: string | null;
  workflowId: string | null;
  adresseId: string | null;
  delaiS: number;
  /** La plage de l'agent répondeur (0401), telle qu'elle est écrite : elle ne joue qu'en mode `agent`. */
  agentPlage: PlageAgent;
  /** L'agent de Meta est allumé (disponible), répondeur ou en veille. */
  mbaAllume: boolean;
  /** Il peut l'être : un numéro, et Meta l'a ouvert. Une lecture de Meta en échec vaut `false` (la position est grisée). */
  mbaConfigurable: boolean;
  /** Le modèle est configuré sur l'instance : sans lui, la position « Agent IA » est grisée. */
  modeleDisponible: boolean;
  agentsActifs: Array<{ id: string; label: string }>;
  scenariosPublies: Array<{ id: string; name: string }>;
  /** Les adresses actives de webhooks sortants : les cibles possibles du mode `application`. */
  adressesActives: Array<{ id: string; url: string }>;
}

export async function lireRepondeur(
  deps: Pick<DepsReglageRepondeur, 'reglages' | 'activation' | 'scenarios' | 'gatewayDisponible' | 'offres' | 'adresses'>,
  tenantId: string,
  agentsActifs: (tenantId: string) => Promise<Array<{ id: string; label: string }>>,
): Promise<EtatRepondeur> {
  const [r, configurable, agents, scenarios, offre, adresses] = await Promise.all([
    deps.reglages.get(tenantId),
    // Une panne de lecture chez Meta grise la position : c'est un affichage, l'écran ne doit pas tomber pour lui.
    // Le choix lui-même, s'il est tenté, redemande et refuse lisiblement.
    agentDeMetaConfigurable(deps.activation, tenantId).catch(() => false),
    agentsActifs(tenantId),
    deps.scenarios.listResume(tenantId, 'general'),
    deps.offres.offreDe(tenantId),
    deps.adresses.lister(tenantId),
  ]);
  const { fonctions } = offre.droits;
  return {
    mode: r.repondeurMode,
    // Le mode qui s'applique SOUS L'OFFRE (lot 6, B2a) : en Base, « MBA » et « Scénario » se lisent « Équipe ».
    modeEffectif: modeEffectif(sousLOffre(r, fonctions)),
    agentId: r.repondeurAgentId,
    workflowId: r.repondeurWorkflowId,
    adresseId: r.repondeurAdresseId,
    delaiS: r.repondeurDelaiScenarioS,
    // Hors du mode `agent`, « toujours » : une plage restée d'un passé (`setMbaEnabled` change le mode sans elle) ne se
    // présélectionne pas au retour à l'agent, pas plus que `plageEcrite` ne l'écrirait.
    agentPlage: r.repondeurMode === 'agent' ? r.repondeurAgentPlage : PLAGE_AGENT_DEFAUT,
    mbaAllume: r.mbaEnabled,
    // Allumé, il l'est forcément : la lecture de Meta ne grise pas une position déjà en service.
    // Hors offre, la position est grisée, comme un agent de Meta que Meta n'a pas ouvert sur ce numéro.
    mbaConfigurable: fonctions.has('agent_meta') && (r.mbaEnabled || configurable),
    modeleDisponible: deps.gatewayDisponible,
    agentsActifs: agents.map((a) => ({ id: a.id, label: a.label })),
    scenariosPublies: fonctions.has('scenarios') ? scenarios.filter((s) => s.nodeCount > 0).map((s) => ({ id: s.id, name: s.name })) : [],
    adressesActives: adressesQuiRecoivent(adresses, offre.droits.limites.adressesWebhook).map((a) => ({ id: a.id, url: a.url })),
  };
}

/**
 * L'ancienne forme du réglage (lot 5 : un agent, ou `null`), encore acceptée par l'outil MCP `set_default_responder` :
 * un agent = le mode `agent` ; `null` = « aucun agent IA », donc l'agent de Meta s'il est allumé (ce qu'il était, une fois
 * l'agent IA retiré, avant RC6), sinon l'équipe.
 */
export function choixDeLAncienneForme(agentId: string | null, mbaAllume: boolean): ChoixRepondeur {
  if (agentId !== null) return { mode: 'agent', agentId };
  return mbaAllume ? { mode: 'mba' } : { mode: 'equipe' };
}

/**
 * L'ancienne forme, lue SOUS L'OFFRE (lot 6, B2a) : le seul point d'entrée de l'outil MCP.
 * Sans `agent_meta`, l'agent de Meta se lit éteint (`sousLOffre`), donc `null` vaut l'équipe : sinon un espace revenu
 * en Base, l'agent de Meta allumé, prenait un 402 « mba » en voulant seulement retirer son agent IA répondeur.
 */
export async function choixDeLAncienneFormeSousLOffre(
  deps: Pick<DepsReglageRepondeur, 'reglages' | 'offres'>, tenantId: string, agentId: string | null,
): Promise<ChoixRepondeur> {
  return choixDeLAncienneForme(agentId, (await reglagesSousLOffre(deps, tenantId)).mbaEnabled);
}

/** L'erreur Postgres d'une contrainte, lue sans `as` sur sa forme. */
function codeSql(err: unknown): string | null {
  if (err === null || typeof err !== 'object') return null;
  const { code } = err as Record<string, unknown>;
  return typeof code === 'string' ? code : null;
}

/**
 * Ce qu'un choix écrirait, jugé SANS RIEN ÉCRIRE, ni chez Meta ni chez nous : `ecrit`, le réglage ; `libelle`, sa ligne de
 * l'historique ; `nom`, le nom de la cible (l'agent IA, le scénario, l'adresse ; `null` pour l'agent de Meta et l'équipe).
 * Refuse une cible inconnue (404), un agent inactif ou un scénario non publié (422), une instance sans modèle (422), un
 * délai hors bornes (400). 🔴 La règle unique de ses trois portes : la carte de l'Accueil et l'outil MCP par
 * `choisirRepondeur`, et le oui d'un administrateur (B1, `src/mise-en-ligne/repondeur.ts`), à la préparation et au clic.
 * L'agent de Meta configurable ne se juge pas ici : la question part chez Meta, et seul son allumage la pose.
 */
export async function jugerChoix(
  deps: DepsReglageRepondeur, tenantId: string, choix: ChoixRepondeur,
  avant: Pick<ReglageEnVigueur, 'repondeurDelaiScenarioS' | 'repondeurMode' | 'repondeurAgentPlage'>,
): Promise<Issue<{ ecrit: ChoixRepondeurEcrit; libelle: string; nom: string | null }>> {
  switch (choix.mode) {
    case 'equipe':
      return { ok: true, valeur: { ecrit: { mode: 'equipe' }, libelle: 'l’équipe', nom: null } };
    case 'agent': {
      // Identifiant mal formé : 404, sinon Postgres lèverait sur la colonne `uuid` (donc un 500).
      if (!estUuid(choix.agentId)) return refus(404, AGENT_INTROUVABLE);
      if (!deps.gatewayDisponible) return refus(422, PAS_DE_MODELE);
      const agent = await deps.agents.complet(tenantId, choix.agentId);
      if (!agent) return refus(404, AGENT_INTROUVABLE);
      if (agent.status !== 'active') return refus(422, PAS_ACTIF);
      const plage = plageEcrite(avant, choix.plage);
      return {
        ok: true,
        valeur: {
          ecrit: { mode: 'agent', agentId: agent.id, plage },
          libelle: `l’agent IA ${agent.label}${plage === 'ferme' ? ' (seulement quand l’espace est fermé)' : ''}`,
          nom: agent.label,
        },
      };
    }
    case 'scenario': {
      if (!estUuid(choix.workflowId)) return refus(404, SCENARIO_INTROUVABLE);
      const delaiS = choix.delaiS ?? avant.repondeurDelaiScenarioS;
      if (!Number.isInteger(delaiS) || delaiS < DELAI_SCENARIO_MIN_S || delaiS > DELAI_SCENARIO_MAX_S) return refus(400, DELAI_HORS_BORNES);
      const wf = await deps.scenarios.getById(choix.workflowId, tenantId);
      // Le répondeur ne lance que le Builder : un scénario d'un autre rayon est un inconnu (menu « Scénario », décision 1).
      if (!wf || wf.rayon !== 'general') return refus(404, SCENARIO_INTROUVABLE);
      // « Publié » = le graphe en ligne porte au moins un bloc (la règle de `listPublies`) : sinon il ne jouerait rien.
      if (wf.graph.nodes.length === 0) return refus(422, PAS_PUBLIE);
      return {
        ok: true,
        valeur: {
          ecrit: { mode: 'scenario', workflowId: wf.id, delaiS },
          libelle: `le scénario ${wf.name} (au plus une fois toutes les ${heures(delaiS)} par contact)`,
          nom: wf.name,
        },
      };
    }
    case 'mba':
      return { ok: true, valeur: { ecrit: { mode: 'mba' }, libelle: 'l’agent de Meta', nom: null } };
    case 'application': {
      if (!estUuid(choix.adresseId)) return refus(404, ADRESSE_INTROUVABLE);
      const a = await deps.adresses.lire(tenantId, choix.adresseId);
      if (!a) return refus(404, ADRESSE_INTROUVABLE);
      if (!a.active) return refus(422, ADRESSE_EN_PAUSE);
      const [toutes, o] = await Promise.all([deps.adresses.lister(tenantId), deps.offres.offreDe(tenantId)]);
      if (!adressesQuiRecoivent(toutes, o.droits.limites.adressesWebhook).some((x) => x.id === a.id)) return refus(422, ADRESSE_HORS_OFFRE);
      return { ok: true, valeur: { ecrit: { mode: 'application', adresseId: a.id }, libelle: `votre application (${a.url})`, nom: a.url } };
    }
  }
}

/**
 * Règle qui répond au client. Refuse ce que `jugerChoix` refuse, et un agent de Meta qui n'est pas configurable (422) ;
 * un état de Meta illisible ou un refus de Meta à l'allumage (409) n'écrit rien.
 */
export async function choisirRepondeur(
  deps: DepsReglageRepondeur, tenantId: string, choix: ChoixRepondeur, auteur: AuteurModification,
): Promise<Issue<ReglageRepondeur>> {
  // Le gel au retour en Base (lot 6, B2a) : refusé AVANT toute lecture ou écriture, ni chez Meta ni chez nous.
  if (choix.mode === 'mba' || choix.mode === 'scenario') {
    const fonction = choix.mode === 'mba' ? 'agent_meta' : 'scenarios';
    if (!(await deps.offres.offreDe(tenantId)).droits.fonctions.has(fonction)) return refusFonction(fonction);
  }
  const avant = await deps.reglages.get(tenantId);
  const juge = await jugerChoix(deps, tenantId, choix, avant);
  if (!juge.ok) return juge;
  const { ecrit, libelle } = juge.valeur;

  // Déjà le réglage en vigueur (agent de Meta allumé s'il est choisi) : rien à faire, rien à journaliser.
  if (memeReglage(avant, ecrit)) {
    return { ok: true, valeur: vue(ecrit, avant.repondeurDelaiScenarioS, false, { retires: 0, refuses: 0 }) };
  }

  // Le mode `mba` exige l'agent de Meta ALLUMÉ : on l'allume avant d'écrire, et un refus n'écrit rien.
  let agentDeMetaAllume = false;
  if (ecrit.mode === 'mba' && !avant.mbaEnabled) {
    try {
      if (!(await agentDeMetaConfigurable(deps.activation, tenantId))) return refus(422, MBA_NON_CONFIGURE);
      const r: ResultatActivation = await appliquerActivation(deps.activation, tenantId, true);
      // Configurable un instant plus tôt, plus maintenant (numéro délié, éligibilité retirée) : la course est fugace, et
      // l'Accueil en fait autant (le drapeau seul est écrit, `appliquerActivation`, donc `setMbaEnabled` et sa règle de
      // mode). On le dit plutôt que d'annoncer un répondeur que Meta ne fera pas parler.
      if (r.chezMeta !== 'applique') return refus(422, MBA_NON_CONFIGURE);
      agentDeMetaAllume = true;
    } catch (err) {
      // 4xx, jamais 5xx (Cloudflare remplacerait le corps). Rien n'a été écrit, ni chez Meta ni chez nous. Le code sépare
      // un « non » de Meta d'une question qui n'a pas abouti (illisible, injoignable) : le oui d'un administrateur (B1) clôt
      // le premier, et reprend le second.
      if (err instanceof EtatMetaIllisible) return refus(409, ILLISIBLE, { code: META_INDISPONIBLE });
      if (err instanceof MetaARefuse) {
        return err.definitif ? refus(409, META_REFUSE, { code: 'meta_refuse' }) : refus(409, META_INJOIGNABLE, { code: META_INDISPONIBLE });
      }
      throw err;
    }
  }

  try {
    await deps.reglages.setRepondeur(tenantId, ecrit);
  } catch (err) {
    // L'agent ou le scénario a été supprimé entre la lecture et l'écriture (clé étrangère).
    if (codeSql(err) === '23503') {
      return refus(404, ecrit.mode === 'scenario' ? SCENARIO_INTROUVABLE : ecrit.mode === 'application' ? ADRESSE_INTROUVABLE : AGENT_INTROUVABLE);
    }
    throw err;
  }

  // L'audience de l'agent de Meta suit le répondeur (décision de Julien du 2026-11-20) : tout le monde s'il l'est devenu,
  // sa liste seule s'il ne l'est plus, sans quoi il répondrait encore aux inconnus par-dessus le répondeur choisi. JUSTE
  // après le réglage (relecture) : le vidage de la liste qui suit peut lever, et une reprise du geste s'arrêterait sur
  // `memeReglage` sans jamais aligner. Ne lève jamais ; le réalignement périodique est le filet.
  await deps.activation.alignerAudience(tenantId);

  // L'espace QUITTE le mode `mba` (écrit, même agent de Meta éteint : sa liste peut encore porter des contacts).
  let liste = { retires: 0, refuses: 0 };
  let fils: number | null = 0;
  if (avant.repondeurMode === 'mba' && ecrit.mode !== 'mba') {
    liste = await deps.liste.toutRetirer(tenantId);
    fils = await reprendreLesFils(deps, tenantId);
  }
  const delaiApres = ecrit.mode === 'scenario' ? ecrit.delaiS : avant.repondeurDelaiScenarioS;
  await journaliserLigne(deps, tenantId, avant, ecrit, `Qui répond au client : ${libelle}`, { liste, fils }, auteur);
  return { ok: true, valeur: vue(ecrit, delaiApres, agentDeMetaAllume, liste) };
}

/**
 * Ce choix est-il déjà le réglage en vigueur ? Le délai absent d'un scénario vaut celui en vigueur, comme à l'écriture.
 * `set_default_responder` le demande avant de préparer un robot (B1) : un réglage déjà en place n'a rien à montrer, il passe
 * par `choisirRepondeur`, qui ne l'écrit pas.
 */
export function dejaEnVigueur(avant: ReglageEnVigueur, choix: ChoixRepondeur): boolean {
  return memeReglage(avant, choix.mode === 'scenario'
    ? { mode: 'scenario', workflowId: choix.workflowId, delaiS: choix.delaiS ?? avant.repondeurDelaiScenarioS }
    : choix.mode === 'agent' ? { mode: 'agent', agentId: choix.agentId, plage: plageEcrite(avant, choix.plage) }
      : choix);
}

/**
 * Le même réglage que celui en vigueur ? Le délai ne compte qu'en mode `scenario`, la plage qu'en mode `agent`. Le oui
 * d'un administrateur (B1) le lit aussi : un bouton dont le réglage est déjà en place n'a rien à faire.
 * 🔴 La plage COMPTE : sans elle, passer le même agent de « toujours » à « fermé » se lirait « déjà en place », et ne
 * s'écrirait jamais (`tests/repondeur-reglage.test.ts`).
 */
export function memeReglage(avant: ReglageEnVigueur, ecrit: ChoixRepondeurEcrit): boolean {
  if (avant.repondeurMode !== ecrit.mode) return false;
  switch (ecrit.mode) {
    case 'mba': return avant.mbaEnabled;
    case 'equipe': return true;
    case 'agent': return avant.repondeurAgentId === ecrit.agentId && avant.repondeurAgentPlage === ecrit.plage;
    case 'scenario': return avant.repondeurWorkflowId === ecrit.workflowId && avant.repondeurDelaiScenarioS === ecrit.delaiS;
    case 'application': return avant.repondeurAdresseId === ecrit.adresseId;
  }
}

function vue(ecrit: ChoixRepondeurEcrit, delaiS: number, agentDeMetaAllume: boolean, liste: { retires: number; refuses: number }): ReglageRepondeur {
  return {
    mode: ecrit.mode,
    agentId: ecrit.mode === 'agent' ? ecrit.agentId : null,
    workflowId: ecrit.mode === 'scenario' ? ecrit.workflowId : null,
    adresseId: ecrit.mode === 'application' ? ecrit.adresseId : null,
    delaiS,
    agentPlage: ecrit.mode === 'agent' ? ecrit.plage : null,
    agentDeMetaAllume,
    liste,
  };
}

/** « 24 h », « 3 jours » : le délai tel que l'historique le dit. */
function heures(s: number): string {
  return s % 86400 === 0 && s >= 86400 * 2 ? `${s / 86400} jours` : `${Math.round(s / 3600)} h`;
}

/**
 * Les fils encore donnés à l'agent de Meta reviennent aux robots, APRÈS le réglage : écrite avant, une conversation
 * reprise serait relue en mode `mba` et confiée de nouveau. 🔴 Au mieux, pour la même raison que le journal : le
 * réglage est écrit, un échec ici ne doit pas faire réessayer le geste. `null` = échec.
 */
async function reprendreLesFils(deps: DepsReglageRepondeur, tenantId: string): Promise<number | null> {
  try {
    return await deps.fils.reprendreLesFilsDeMeta(tenantId);
  } catch (err) {
    journaliser('error', 'repondeur_fils_de_meta_non_repris', { err, tenantId });
    return null;
  }
}

/**
 * La ligne `repondeur` de l'historique. Sur l'agent IA concerné (le nouveau, sinon celui qu'on quitte) : c'est sa page
 * qui la montre ; sinon sur l'agent de Meta, unique par espace, le seul autre écran d'historique. 🔴 Au mieux : le
 * réglage est déjà écrit, et traiter un échec de journal en échec ferait réessayer un geste passé (un second allumage
 * chez Meta).
 */
async function journaliserLigne(
  deps: DepsReglageRepondeur, tenantId: string, avant: ReglageEnVigueur,
  ecrit: ChoixRepondeurEcrit, libelle: string, effets: unknown, auteur: AuteurModification,
): Promise<void> {
  const agentConcerne = ecrit.mode === 'agent' ? ecrit.agentId : (avant.repondeurMode === 'agent' ? avant.repondeurAgentId : null);
  try {
    await deps.historique.ecrire(tenantId, {
      ...(agentConcerne !== null ? { surface: 'agent' as const, surfaceId: agentConcerne } : { surface: 'mba' as const, surfaceId: null }),
      element: 'repondeur', operation: 'modification', cible: null, libelle,
      avant: {
        mode: avant.repondeurMode, modeEffectif: modeEffectif(avant), agentId: avant.repondeurAgentId,
        workflowId: avant.repondeurWorkflowId, adresseId: avant.repondeurAdresseId, delaiS: avant.repondeurDelaiScenarioS, mbaEnabled: avant.mbaEnabled,
        ...(avant.repondeurMode === 'agent' ? { plage: avant.repondeurAgentPlage } : {}),
      },
      apres: { ...ecrit, effets },
      origine: auteur.origine, acteurEmail: null, acteurId: auteur.userId,
    });
  } catch (err) {
    journaliser('error', 'repondeur_non_journalise', { err, tenantId });
  }
}
