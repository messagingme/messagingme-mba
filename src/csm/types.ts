import type { NomOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { DemandeAction } from '../mise-en-ligne/mise-en-ligne';
import type { Recette } from '../workflow/recette';
import type { FamilleOutil } from './outils-du-client';

/**
 * LA FORME D'UN BESOIN DU CATALOGUE DE SOLUTIONS DU CSM (lot 2 du CSM virtuel, livraison 1, plan
 * `docs/superpowers/plans/2026-12-03-csm-lot2-savoir-faire.md`). Pour un besoin fréquent d'un petit compte Pro : deux à
 * quatre niveaux de solution, chacun avec ce qu'il faut avant et la lecture qui le vérifie, ce que le CSM fait, ce que la
 * personne fait, ce qui part au oui, le test, les limites et la fiche d'aide qui permet de le retoucher seul. Une seule
 * source : la compétence de Claude Code et la consigne des lots 3 et 4 en sont générées, jamais retouchées à la main.
 *
 * 🔴 AUCUNE OFFRE NI AUCUN PRIX ÉCRITS. L'offre d'un niveau se dérive de ses outils là où on l'affiche (`offreDeLaCarte`,
 * `src/offres/offre-des-outils.ts`, que la consigne lit), et `src/` n'importe rien de `scripts/`. Ce que le type ne peut pas dire (un outil
 * servi, un prérequis vérifié par une lecture, une fiche qui existe, un nom conforme), `tests/csm-catalogue.test.ts` le
 * tient sur chaque besoin du catalogue.
 */

/**
 * Ce qu'il faut avant un niveau, et la LECTURE qui le vérifie (un outil annoncé `readOnlyHint`) : « jamais une solution
 * dont le prérequis n'est pas vérifié », rendue mécanique. Ce qu'aucune lecture de l'espace ne vérifie (un lien d'agenda,
 * une clé chez un tiers) n'est pas un prérequis : c'est un geste de la personne.
 */
export interface Prerequis {
  /** Ce qu'il faut, dit à la personne : « un modèle de rappel approuvé par Meta ». */
  quoi: string;
  verifiePar: NomOutilMcp;
}

/**
 * Une étiquette ou un champ qu'un niveau pose, nommé selon la convention du CSM (décision 7, `refusDuNom`) : ce qui s'est
 * produit, en minuscules et tirets bas (`rdv_demande`, jamais `rdv_pris`). Un geste n'existe que si quelque chose le lit :
 * `luPar` le nomme (une automation « un tag est posé », une condition de scénario, une cible de campagne, un chiffre),
 * et le CSM le dit en le posant, sans redemander.
 */
export interface NomPose {
  nom: string;
  luPar: string;
}

/**
 * Un cas type : un client qui a ce besoin, tel que le banc du lot 3 le jouera face au CSM, et un contact de ce client, tel
 * que le test du niveau construit le jouera pendant l'essai réel (`simulate_scenario` pour un scénario, l'outil que le
 * niveau nomme pour le reste : relecture du code du lot 2).
 */
export interface CasType {
  /** Le client du CSM : son métier, ses outils, ce qu'il dit en une phrase. */
  client: string;
  /** Ce que fait un de ses contacts dans le parcours : les réponses à simuler. */
  contact: string;
  /** Ce qu'on attend : le niveau qu'un bon conseil lui propose, et où le parcours mène son contact. */
  attendu: string;
}

/** Comment on teste un niveau (décision 4 : la simulation, puis le bouton ; le téléphone proposé, jamais exigé). */
export interface TestDuNiveau {
  /** Ce qu'on fait et ce qu'on regarde, en une ou deux phrases. */
  comment: string;
  /** Les outils du test, dans l'ordre : ce qui joue les deux cas types (`simulate_scenario` pour un scénario), puis ce qui relit. */
  outils: readonly NomOutilMcp[];
}

/** Un niveau de solution. Son rang est sa place dans `niveaux`, du plus simple au plus poussé. */
export interface Niveau {
  /** Son nom court, celui du tableau du cadrage : « Simple », « Suivi ». */
  titre: string;
  /** La solution, en une phrase pour la personne. */
  solution: string;
  prerequis: readonly Prerequis[];
  /** Ce que le CSM fait : les outils, dans l'ordre. L'offre du niveau s'en dérive, elle ne s'écrit jamais. */
  outils: readonly NomOutilMcp[];
  /** Ce que la personne fait elle-même, guidée par le CSM : ce qui engage son identité, son argent, sa responsabilité. */
  gestesDeLaPersonne: readonly string[];
  /** Ce qui part au oui, sur le clic du bouton qui nomme l'effet (« Activer sur WhatsApp ») : les actions de la mise en ligne. */
  auOui: ReadonlyArray<DemandeAction['type']>;
  test: TestDuNiveau;
  /** Ce qu'il ne fait pas, dit avant de faire choisir. */
  limites: readonly [string, ...string[]];
  /** La fiche d'aide qui permet de le retoucher seul : son nom dans `docs/aide/fiches/`, sans `.md`. */
  fiche: string;
  /**
   * La compétence du plugin qui mène déjà ce niveau (décision 1 : la relance de panier, `shopify`), le nom de son dossier
   * dans `plugin/skills/` : le CSM la suit au lieu de la refaire, et le catalogue n'en écrit que l'aiguillage.
   */
  competence?: string;
  /** Une recette type de scénario (`create_scenario`), jugée par `lireRecette` ; ce qu'elle pose est déclaré plus bas. */
  recette?: Recette;
  /**
   * Ce qu'il faut savoir pour le construire juste, que ni la recette ni ses outils ne disent (relecture du code du lot 2) :
   * un second scénario, une valeur qui doit égaler une autre. Rendu dans la compétence, donc relu avec elle ; jamais un
   * commentaire du code, que ni le CSM ni la relecture ne lisent.
   */
  construction?: readonly string[];
  etiquettes: readonly NomPose[];
  champs: readonly NomPose[];
}

interface BesoinCommun {
  /** L'identifiant, stable, suivant la convention de nommage du CSM : `agenda`, `qualification_leads`. */
  id: string;
  titre: string;
}

/** Un besoin déclaré, pas encore écrit : son identifiant, son titre, ses déclencheurs au plus. */
export interface BesoinAEcrire extends BesoinCommun {
  etat: 'a_ecrire';
  /** Ce que la personne dit quand elle a ce besoin, dans ses mots. */
  declencheurs?: readonly string[];
}

/** Un besoin écrit. Deux à quatre niveaux et deux cas types : la garde du catalogue les compte. */
export interface BesoinEcrit extends BesoinCommun {
  etat: 'premier_jet' | 'relu';
  declencheurs: readonly [string, ...string[]];
  /** Les questions de découverte, avant de proposer des niveaux. */
  questions: readonly [string, ...string[]];
  /**
   * Les outils du client dont le besoin dépend (son agenda) : le CSM demande lequel, et avec quelle offre, puis lit sa
   * ligne dans la table des outils du client (`outils-du-client.ts`) avant de proposer un niveau.
   */
  outilsDuClient?: readonly FamilleOutil[];
  casTypes: readonly CasType[];
  niveaux: readonly Niveau[];
}

export type Besoin = BesoinAEcrire | BesoinEcrit;

/** `a_ecrire`, `premier_jet`, puis `relu` sur la parole de Julien seulement, datée dans le commit qui le passe. */
export type EtatBesoin = Besoin['etat'];
