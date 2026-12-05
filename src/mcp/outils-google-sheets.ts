import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { DepsMcp, OutilMcp } from './outils';
import type { PgConnexionsGoogle, SheetGoogle, VueConnexionGoogle } from '../google/connexions.pg';
import { MOTIF_ID_SHEET } from '../google/sheets';
import { ongletsDeLaSheet, type DepsLectureGoogle } from '../google/lecture';
import { RefusOutil, familleDuRefus, refusDuPlafond } from './saisie';

/**
 * L'INTÉGRATION GOOGLE SHEETS DEPUIS CLAUDE (tâche 8 du plan `2026-12-04-integration-google-sheets.md`) : l'état de la
 * carte de Tools > Intégrations > Google Sheets (`GET /integrations/google-sheets`) sous les noms anglais du catalogue, et,
 * sur demande, les onglets d'une Sheet choisie et leurs en-têtes (`GET .../sheets/:id/onglets`) : ce qu'il faut pour
 * régler l'action « Écrire dans Google Sheets » d'un scénario. Pro et au-delà (fonction `console`), au nom d'une personne,
 * comme la carte, réservée aux admins.
 *
 * 🔴 Ni connexion ni choix de Sheet d'ici (`tests/parite/adresses.ts`) : connecter passe par la fenêtre de Google dans le
 * navigateur de l'admin, et choisir une Sheet par le sélecteur de Google, sur SON Drive (droit `drive.file`).
 */
export interface DepsEtatGoogleSheets extends DepsLectureGoogle {
  /** Le MÊME magasin que la carte, passé ENTIER : ses méthodes lisent `this`. */
  magasin: Pick<PgConnexionsGoogle, 'vue' | 'sheets' | 'connexion' | 'refuser' | 'sheet'>;
  /** L'instance sait-elle connecter Google ? Le MÊME calcul que la carte (`googleSheetsDisponible`). */
  disponible: boolean;
}

/** La vue sous les noms de l'outil ; le jeton n'y est jamais (la vue de la carte ne le porte pas). */
export function versEtatGoogleSheets(disponible: boolean, connexion: VueConnexionGoogle | null, sheets: readonly SheetGoogle[]) {
  return {
    available: disponible,
    account: connexion === null ? null : {
      email: connexion.email,
      state: connexion.etat === 'refuse' ? 'refused' : 'valid',
      connected_by: connexion.connecteParEmail,
      connected_at: connexion.connecteLe,
      refused_at: connexion.refuseLe,
    },
    sheets: sheets.map((s) => ({ id: s.spreadsheetId, name: s.nom, picked_at: s.choisieLe })),
  };
}

/** Ce qui reste à faire, dit à Claude d'après l'état : toujours un geste d'admin dans la console. */
function suite(disponible: boolean, connexion: VueConnexionGoogle | null, sheets: readonly SheetGoogle[]): string | null {
  if (!disponible) return 'none possible: this Messaging Me instance cannot connect Google';
  if (connexion === null) {
    return 'an admin connects a Google account in the console, Tools > Integrations > Google Sheets (Google\'s own window), '
      + 'then picks the Sheets the scenarios will write to';
  }
  if (connexion.etat === 'refuse') return 'an admin connects the Google account again in the console, Tools > Integrations > Google Sheets';
  if (sheets.length === 0) {
    return `the admin who connected the Google account${connexion.connecteParEmail ? ` (${connexion.connecteParEmail})` : ''} picks the Sheets `
      + 'in the console, Tools > Integrations > Google Sheets, with Google\'s file picker';
  }
  return null;
}

export const OUTILS_GOOGLE_SHEETS: OutilMcp[] = [
  {
    ...ficheOutilMcp('get_google_sheets_state'),
    fonction: 'console',
    description:
      'Tells whether Google Sheets is connected to the workspace (never the token): the Google account (its email, valid or '
      + 'refused by Google, who connected it) and the Sheets picked in the workspace, the only ones a scenario can write to '
      + '(the app only opens the files picked with Google\'s file picker). With spreadsheet_id (one of the picked Sheets), it '
      + 'also reads its tabs and the first row of each (the column headers): what the "Write to Google Sheets" action of a '
      + 'scenario Action block needs (actionKind google_sheets: spreadsheetId, onglet, mode, colonneTelephone, colonneEspace, '
      + 'colonnes, each column named by its header text). Connecting the account and picking Sheets are an admin\'s gestures '
      + 'in the console, never here: next_step says what is left to do.',
    annotations: { title: 'Read the Google Sheets connection', readOnlyHint: true, openWorldHint: true },
    entree: {
      type: 'object',
      properties: {
        spreadsheet_id: {
          type: 'string', pattern: MOTIF_ID_SHEET.source,
          description: 'Optional: the id of one of the picked Sheets (sheets[].id), to read its tabs and their column headers.',
        },
      },
      additionalProperties: false,
    },
    async executer(deps: DepsMcp, tenantId, args) {
      const g = deps.googleSheets;
      const connexion = await g.magasin.vue(tenantId);
      const sheets = connexion ? await g.magasin.sheets(tenantId) : [];
      const etat = { ...versEtatGoogleSheets(g.disponible, connexion, sheets), next_step: suite(g.disponible, connexion, sheets) };
      const id = args.spreadsheet_id;
      if (id === undefined) return etat;
      if (typeof id !== 'string' || !MOTIF_ID_SHEET.test(id)) {
        throw new RefusOutil('paramètre « spreadsheet_id » : l’identifiant d’une des Sheets choisies (sheets[].id)', 'invalid_args');
      }
      // La lecture appelle Google : sous le plafond des opérations lourdes, comme la route de la carte.
      const c = await deps.couteux.consommer(tenantId);
      if (!c.accepte) throw refusDuPlafond(c.attenteMs);
      const r = await ongletsDeLaSheet(g, tenantId, id);
      if (!r.ok) throw new RefusOutil(r.message, familleDuRefus(r.statut));
      return { ...etat, tabs: r.valeur.map((o) => ({ tab: o.onglet, headers: o.entetes })) };
    },
  },
];
