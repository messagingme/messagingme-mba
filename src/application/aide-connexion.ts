import { estUuid } from '../http/scope';

/**
 * L'AIDE WHATSAPP : l'espace d'où notre assistant répond (`ESPACE_AIDE_WHATSAPP`), et ce qui reste des aides écrites avant le
 * 2026-12-24.
 *
 * 🔴 ELLE N'ÉCRIT PLUS JAMAIS EN PREMIER (Julien, 2026-12-24). Du 23 au 24 décembre, le client laissait son numéro et l'assistant
 * lui écrivait quand sa connexion bloquait. Le premier message à un vrai inconnu a fait retirer l'appareil par WhatsApp 2,8 s
 * après, comme en octobre ; les essais réussis allaient au téléphone de Julien. Depuis, c'est la personne qui écrit, à notre
 * numéro montré dans le panneau d'aide, sur la page de connexion et dans l'e-mail d'aide (`numeroMontre`,
 * `src/application/aide-reponse.ts`). Cet e-mail (`src/emails-produit/aide-connexion.ts`) est le seul message qui part de nous.
 */

/** L'espace d'aide tel que `ESPACE_AIDE_WHATSAPP` le désigne ; vide ou mal formé, `null` : tout est éteint. */
export const espaceAideDe = (valeur: string): string | null => (estUuid(valeur) ? valeur : null);

/** Où en est la personne qui répond à l'espace d'aide. `tenantId` `null` : on lui a écrit, il y a trop longtemps pour le suivre. */
export interface SuiviAide {
  tenantId: string | null;
  /** Sa dernière étape de fenêtre (`ETAPES_FENETRE`), l'écran où Meta l'a vue fermée, le code d'erreur de Meta. */
  etape: string | null;
  ecran: string | null;
  code: string | null;
  at: Date | null;
}

/** ponytail: ne sert plus qu'aux personnes à qui l'aide a écrit avant le 2026-12-24 ; part avec la table `aides_connexion` (todo.md). */
export interface AidesConnexion {
  /** La personne qui écrit à l'espace d'aide ; `null` : l'aide ne lui a jamais écrit. */
  suivi(espaceAide: string, waId: string): Promise<SuiviAide | null>;
  /** Efface les numéros laissés il y a plus de `jours` jours ; rend leur nombre. */
  effacerNumeros(jours: number): Promise<number>;
}

/** Le tag des fiches de l'espace d'aide à qui l'aide a écrit. */
export const TAG_AIDE = 'aide-connexion';
