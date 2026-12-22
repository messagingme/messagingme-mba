import { z } from 'zod';
import { refus, type Issue } from '../lib/issue';
import { estUuid } from '../http/scope';
import type { AgentComplet } from './agent-store';
import { BORNES_FICHE } from './fiche';
import { changerStatut, creerAgent, modifierAgent, MAX_LABEL_AGENT, type AuteurModification, type DepsGestionAgents } from './gestion';
import { MODELE_AGENT_SIMPLE } from './modeles';
import { handlerMaison, outilMaison } from './outils-maison';
import {
  HANDLER_LIRE_FICHE, HANDLER_PASSER_LA_MAIN, outilLireFiche, outilPasserLaMain, type IntegrationsFiche,
} from './setup/couverture';
import { ajouterOutilDAgent, drapeauDOutil, modifierOutilDAgent, type AgentToolsRouteDeps, type OutilsAgentDep } from '../http/agent-tools';
import { redigerObjectif, RECLAMATION_MAX, type DepsRedactionObjectif } from './simple-objectif';
import { DONNEE_RE, DONNEES_MAX, TOUTES_LES_DONNEES } from '../../web/lib/partage/donnees-agent';

/**
 * LE MODE SIMPLE DE L'AGENT IA (plan `docs/superpowers/plans/2026-12-21-agent-ia-mode-simple.md`, tâches 1 et 3).
 *
 * Deux gestes serveur encadrent le chat scripté de la console : CRÉER l'agent au premier clic (la connaissance s'importe
 * par les routes existantes, qui exigent un agent), puis TERMINER : rédiger l'objectif, poser et activer les outils,
 * régler le transfert, activer l'agent. 🔴 Jamais le répondeur de l'espace : l'agent actif ne parle à personne tant que
 * le client ne l'a pas placé dans un scénario ou désigné répondeur (décision de Julien du 2026-12-21).
 */

/** Combien de suffixes essayer quand « Assistant <espace> » est pris : au-delà, un refus lisible plutôt qu'une boucle. */
export const ESSAIS_NOM_MAX = 20;
/** La description de « Passer la main » : même borne que l'écriture d'un outil (`patchSchema`, agent-tools.ts). */
export const QUAND_MAX = 2000;
export const TON_SIMPLE = 'Vouvoie toujours le client. Chaleureux, clair et bref : deux ou trois phrases par message.';

const DEJA_PASSE = 'cet agent n’est plus en brouillon : réglez-le dans ses onglets.';
const BASE_VIDE = 'la base de connaissance est vide : ajoutez au moins une source avant de terminer.';
const QUAND_JAMAIS = 'décrivez les conversations que l’agent doit transférer à votre équipe.';

/** La boutique de l'espace, proposée d'office comme base de connaissance. */
export interface BoutiqueSimple {
  plateforme: 'shopify' | 'woocommerce';
  /** L'adresse publique du site, à lire comme n'importe quel site. */
  adresse: string;
}

export interface DepsAgentSimple extends DepsGestionAgents {
  nomDeLEspace(tenantId: string): Promise<string>;
  /** Au mieux : un échec rend `null`, la création n'en dépend pas. */
  boutique(tenantId: string): Promise<BoutiqueSimple | null>;
  /** Ce qui écrit sur les fiches clients (Shopify, champs HubSpot) : les cartes de la question 2 et la carte de l'outil. */
  integrations(tenantId: string): Promise<IntegrationsFiche>;
  outils: Pick<OutilsAgentDep, 'ajouter' | 'listToutes' | 'patch' | 'activer'>;
  sortiesDeLAgent: AgentToolsRouteDeps['sortiesDeLAgent'];
  connaissance: { lister(tenantId: string, agentId: string): Promise<ReadonlyArray<{ titre: string }>> };
  /** `null` sans clé de modèle : l'objectif vient alors du gabarit. */
  redaction: DepsRedactionObjectif | null;
}

const uneLigne = (t: string): string => t.replace(/\s+/g, ' ').trim();

/** Le nom de l'agent, « Assistant <espace> », puis « Assistant <espace> 2 », borné AVANT le suffixe. */
export function nomCandidat(espace: string, n: number): string {
  const suffixe = n > 1 ? ` ${n}` : '';
  return `Assistant ${uneLigne(espace)}`.slice(0, MAX_LABEL_AGENT - suffixe.length).trim() + suffixe;
}

/** Le nom que l'agent se donne dans la conversation : sans suffixe, le client ne connaît qu'un assistant. */
export function nomDeFiche(espace: string): string {
  return `Assistant ${uneLigne(espace)}`.slice(0, BORNES_FICHE.nom).trim();
}

const SANS_INTEGRATION: IntegrationsFiche = { shopify: false, hubspot: [] };

export interface CreationSimple {
  agent: AgentComplet;
  boutique: BoutiqueSimple | null;
  /** Les libellés des champs HubSpot importés sur les fiches : une carte de la question 2. */
  champsHubspot: string[];
}

/**
 * Le nom que le client a tapé (« Nommez cet agent IA », première question des deux parcours depuis le 2026-12-22). Interne : le
 * nom que l'agent se donne reste `nomDeFiche`. Absent (une console d'avant) : le nom déduit, avec son suffixe.
 */
export const saisieCreationSimple = z.object({ label: z.string().trim().min(1).max(MAX_LABEL_AGENT).optional() });

export async function creerAgentSimple(
  deps: DepsAgentSimple, tenantId: string, auteur: AuteurModification, corps: unknown = {},
): Promise<Issue<CreationSimple>> {
  const lu = saisieCreationSimple.safeParse(corps ?? {});
  if (!lu.success) return refus(400, `nom de l’agent invalide : de 1 à ${MAX_LABEL_AGENT} caractères`);
  const saisi = lu.data.label;
  const espace = uneLigne(await deps.nomDeLEspace(tenantId)) || 'votre entreprise';
  // Le modèle du mode Simple, pas le défaut du serveur : même substitution que `create_agent` (outils-agent.ts).
  const gestion: DepsGestionAgents = { ...deps, modeleParDefaut: MODELE_AGENT_SIMPLE };
  let cree: AgentComplet | null = null;
  for (let n = 1; n <= ESSAIS_NOM_MAX && cree === null; n++) {
    const r = await creerAgent(gestion, tenantId, { label: saisi ?? nomCandidat(espace, n) });
    if (r.ok) cree = r.valeur;
    // 409 = nom pris (`LabelAgentDejaPris`) : le suivant. Tout autre refus (crédit, clé) part tel quel au client.
    // Un nom CHOISI n'est jamais suffixé dans le dos du client : il en choisit un autre.
    else if (r.statut !== 409 || saisi !== undefined) return r;
  }
  if (cree === null) {
    return refus(409, `aucun nom libre pour l’agent après ${ESSAIS_NOM_MAX} essais : renommez un de vos agents « Assistant … » et réessayez.`);
  }
  const nomme = await modifierAgent(deps, tenantId, cree.id, { contenu: { nom: nomDeFiche(espace) } }, auteur);
  const [boutique, integrations] = await Promise.all([
    deps.boutique(tenantId).catch(() => null),
    deps.integrations(tenantId).catch(() => SANS_INTEGRATION),
  ]);
  return {
    ok: true,
    valeur: { agent: nomme.ok ? nomme.valeur : cree, boutique, champsHubspot: integrations.hubspot.map((c) => c.libelle) },
  };
}

const QUAND = z.string().trim().min(1).max(QUAND_MAX);
export const saisieFinSimple = z.object({
  /**
   * Ce que l'agent lira de la fiche, coché par le client (`donnees-agent.ts`) ; vide = rien, l'outil n'est pas posé. Un booléen
   * vient d'une console d'avant ce choix : oui = tout, non = rien.
   */
  donnees: z.union([z.boolean(), z.array(z.string().regex(DONNEE_RE)).max(DONNEES_MAX)]),
  transfert: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('always'), quand: QUAND }),
    z.object({ mode: z.literal('business_hours'), quand: QUAND }),
    z.object({ mode: z.literal('never'), reclamation: z.string().trim().max(RECLAMATION_MAX) }),
  ]),
});
export type SaisieFinSimple = z.infer<typeof saisieFinSimple>;

interface OutilVoulu {
  handler: string;
  actif: boolean;
  /** Absent : les mots du catalogue, posés à l'ajout. */
  mots?: { description?: string; nePasUtiliser?: string; donneesLues?: readonly string[] };
}

/**
 * Pose un outil maison voulu, ou le laisse inactif s'il ne l'est pas. Par HANDLER, sur la liste relue à chaque fois :
 * relancer la fin (double clic, coupure) ne pose jamais un outil en double.
 */
async function poserOutil(
  deps: DepsAgentSimple, tenantId: string, agentId: string, voulu: OutilVoulu, par: string,
): Promise<Issue<null>> {
  const poses = await deps.outils.listToutes(tenantId, agentId);
  let outil = poses.find((o) => o.origin === 'mba' && handlerMaison(o) === voulu.handler) ?? null;
  if (outil === null && !voulu.actif) return { ok: true, valeur: null };
  if (outil === null) {
    const ajout = await ajouterOutilDAgent(deps.outils, tenantId, agentId, { handler: voulu.handler });
    if (!ajout.ok) return ajout;
    outil = ajout.valeur;
  }
  if (voulu.mots) {
    const mots = await modifierOutilDAgent(
      { outils: deps.outils, sortiesDeLAgent: deps.sortiesDeLAgent }, tenantId, agentId, outil.id, voulu.mots,
    );
    if (!mots.ok) return mots;
  }
  if (outil.actif !== voulu.actif) {
    const drapeau = await drapeauDOutil(
      (t, a, i, v, p) => deps.outils.activer(t, a, i, v, p), tenantId, agentId, outil.id, voulu.actif, par,
    );
    if (!drapeau.ok) return drapeau;
  }
  return { ok: true, valeur: null };
}

export async function terminerAgentSimple(
  deps: DepsAgentSimple, tenantId: string, agentId: string, corps: unknown, auteur: AuteurModification,
): Promise<Issue<AgentComplet>> {
  const lu = saisieFinSimple.safeParse(corps ?? {});
  if (!lu.success) {
    const detail = lu.error.issues.map((i) => `${i.path.join('.') || '(racine)'} : ${i.message}`).join(' ; ');
    return refus(400, `champs invalides : ${detail}`);
  }
  if (!estUuid(agentId)) return refus(404, 'agent introuvable');
  // L'activation des outils exige un utilisateur identifié (`drapeauDOutil`) : refusé ICI, avant d'écrire quoi que ce soit.
  if (!auteur.userId) return refus(403, 'activation impossible sans utilisateur identifié');
  const agent = await deps.agents.complet(tenantId, agentId);
  if (agent === null) return refus(404, 'agent introuvable');
  if (agent.status !== 'draft') return refus(409, DEJA_PASSE);
  // Avant tout appel au modèle : un agent sans connaissance ne s'activerait pas, inutile de payer sa rédaction.
  const fiches = await deps.connaissance.lister(tenantId, agentId);
  if (fiches.length === 0) return refus(422, BASE_VIDE);

  const { transfert } = lu.data;
  const lues = typeof lu.data.donnees === 'boolean' ? (lu.data.donnees ? TOUTES_LES_DONNEES : []) : [...new Set(lu.data.donnees)];
  const donnees = lues.length > 0;
  const catalogueMain = outilMaison(HANDLER_PASSER_LA_MAIN);
  const main = transfert.mode === 'never'
    ? null
    : outilPasserLaMain(transfert.quand, undefined, catalogueMain?.nePasUtiliser.fr ?? '', QUAND_MAX);
  if (transfert.mode !== 'never' && main === null) return refus(400, QUAND_JAMAIS);

  const integrations = await deps.integrations(tenantId).catch(() => SANS_INTEGRATION);
  const objectif = await redigerObjectif(deps.redaction, tenantId, {
    espace: uneLigne(await deps.nomDeLEspace(tenantId)) || 'votre entreprise',
    titresFiches: fiches.map((f) => f.titre),
    donnees,
    transfert: transfert.mode === 'never' ? 'non' : 'oui',
    reclamation: transfert.mode === 'never' && transfert.reclamation !== '' ? transfert.reclamation : null,
  });

  // La fiche et le mode de transfert ensemble, sous le verrou de version lu plus haut.
  const fiche = await modifierAgent(deps, tenantId, agentId, {
    contenu: { objectif, ton: TON_SIMPLE },
    transfertMode: transfert.mode,
    ficheVersionAttendue: agent.ficheVersion,
  }, auteur);
  if (!fiche.ok) return fiche;

  // 🔴 Activés par le serveur, comme « Lire la fiche du contact » depuis le 2026-11-23 : c'est le choix du client qui
  // les demande, et le mode Simple n'a pas d'onglet Outils où il irait les allumer.
  const carteFiche = donnees ? outilLireFiche({ outilsApi: [], systemesApi: [], mcp: [], outilsMcp: [], integrations }, lues) : null;
  const voulus: OutilVoulu[] = [
    { handler: 'chercher_connaissance', actif: true },
    { handler: HANDLER_LIRE_FICHE, actif: donnees, ...(donnees ? { mots: { donneesLues: lues, ...(carteFiche ? { description: carteFiche.description, nePasUtiliser: carteFiche.nePasUtiliser } : {}) } } : {}) },
    { handler: HANDLER_PASSER_LA_MAIN, actif: main !== null, ...(main ? { mots: { description: main.description, nePasUtiliser: main.nePasUtiliser } } : {}) },
  ];
  const par = auteur.userId;
  for (const voulu of voulus) {
    const pose = await poserOutil(deps, tenantId, agentId, voulu, par);
    if (!pose.ok) return pose;
  }

  // Par `changerStatut` : le même lint d'activation et la même ligne d'historique que partout.
  return changerStatut(deps, tenantId, agentId, 'active', auteur);
}
