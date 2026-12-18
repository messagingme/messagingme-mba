import { slugify } from '../../web/lib/partage/cle-champ';
import { CLE_CHAMP_DEMANDE_RE, CLES_RESERVEES } from '../agent/enchainement';
import { BORNES_GESTE } from '../agent/gestes';
import { LONGUEUR_MAX_ETIQUETTE } from '../crm/poser-etiquette';
import { LONGUEUR_CHAMP_MAX } from '../workflow/recette';
import { AGENDA } from './besoins/agenda';
import { BOUTIQUE_SHOPIFY } from './besoins/boutique-shopify';
import { CAMPAGNE } from './besoins/campagne';
import { DONNEES_DU_CLIENT } from './besoins/donnees-du-client';
import { PARCOURS_CONVERSATION } from './besoins/parcours-conversation';
import { QUALIFICATION_LEADS } from './besoins/qualification-leads';
import { RAPPEL_RENDEZ_VOUS } from './besoins/rappel-rendez-vous';
import { RELANCE_DEVIS_PANIER } from './besoins/relance-devis-panier';
import { REPONDEUR_HORS_HORAIRES } from './besoins/repondeur-hors-horaires';
import type { Besoin } from './types';

/**
 * LE CATALOGUE DE SOLUTIONS DU CSM (lot 2) : les cinq premiers besoins de la décision 1 de Julien (2026-12-03), dans
 * l'ordre du cadrage, un fichier chacun dans `besoins/`. Déclarés `a_ecrire` à la livraison 1, écrits aux livraisons 3 à
 * 7. Puis un sixième, décidé par Julien le 2026-12-03 au soir : démarrer avec sa boutique Shopify ; et un septième, le
 * 2026-12-04 : répondre avec les données du client (sa fiche, son CRM) ; puis, le 2026-12-18, la campagne de bout en bout et
 * le parcours de conversation. Les suivants (le catalogue en vise vingt)
 * attendent le banc du lot 3 (décision 8). `tests/csm-catalogue.test.ts` garde chacun.
 */
export const CATALOGUE: readonly Besoin[] = [
  AGENDA, QUALIFICATION_LEADS, RELANCE_DEVIS_PANIER, RAPPEL_RENDEZ_VOUS, REPONDEUR_HORS_HORAIRES,
  // Le sixième, décidé par Julien le 2026-12-03 au soir, après les cinq de la décision 1.
  BOUTIQUE_SHOPIFY,
  // Le septième, décidé par Julien le 2026-12-04 : « que le bot soit au courant », sa fiche et son CRM.
  DONNEES_DU_CLIENT,
  // Le huitième et sa sous-recette, le 2026-12-18 (parité des deux CSM, lot 4) : la campagne de bout en bout, et le parcours
  // de conversation qu'elle lance, qui sert aussi seul.
  CAMPAGNE, PARCOURS_CONVERSATION,
];

/**
 * LA CONVENTION DE NOMMAGE DU CSM (décision 7) : le nom d'une étiquette ou d'un champ qu'il pose, et l'identifiant d'un
 * besoin. Les quatre règles de l'état des lieux du cadrage : un geste n'existe que si quelque chose le lit
 * (`NomPose.luPar`) ; réutiliser avant de créer (`list_tags`, `list_fields`) ; nommer ce qui s'est produit, en minuscules
 * et tirets bas (`rdv_demande`, jamais `rdv_pris`) ; dire ce qu'on pose, sans redemander. Le serveur ne change pas :
 * c'est le CSM qui s'y tient, et la garde du catalogue qui le vérifie.
 *
 * La longueur est la PLUS STRICTE des bornes du code, calculée ici, jamais recopiée : celle d'un geste de l'agent IA
 * (étiquette, champ), celle d'une étiquette du mini-CRM et celle d'un champ d'une recette de scénario. Un nom conforme
 * passe donc partout où le CSM peut le poser.
 */
export const LONGUEUR_NOM_MAX = Math.min(BORNES_GESTE.tag, BORNES_GESTE.champ, LONGUEUR_MAX_ETIQUETTE, LONGUEUR_CHAMP_MAX);

/**
 * Pourquoi un nom sort de la convention, ou `null` s'il la suit. « Minuscules et tirets bas » se lit dans le code : un nom
 * que `slugify` (la clé qu'un champ reçoit de son libellé, `create_field`) laisse tel quel, et qu'une question de l'agent IA
 * accepte comme clé (`CLE_CHAMP_DEMANDE_RE` : une lettre en tête). Ni `message` ni `deja_demande` : l'outil enchaîné de
 * l'agent IA les prend déjà pour ses paramètres (`CLES_RESERVEES`).
 */
export function refusDuNom(nom: string): string | null {
  if (nom.length > LONGUEUR_NOM_MAX) return `plus de ${LONGUEUR_NOM_MAX} caractères`;
  if (slugify(nom) !== nom || !CLE_CHAMP_DEMANDE_RE.test(nom)) {
    return 'pas en minuscules et tirets bas (une lettre en tête, un seul tiret bas entre deux mots)';
  }
  if (CLES_RESERVEES.includes(nom)) return `réservé à l’agent IA (${CLES_RESERVEES.join(', ')})`;
  return null;
}
