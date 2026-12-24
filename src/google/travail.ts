import { z } from 'zod';
import { MODES_SHEETS } from '../../web/lib/partage/action-sheets';
import { horodatageIso } from '../lib/horodatage-iso';

/**
 * LE TRAVAIL D'ÉCRITURE D'UNE LIGNE (intégration Google Sheets, tâches 5 et 6 du plan
 * `2026-12-04-integration-google-sheets.md`) : ce que le passage d'un parcours FIGE (les valeurs du moment) et enfile, et
 * ce que le worker relit. Il porte des données personnelles (le téléphone, un nom, le résumé) : sa file ne le garde pas
 * une fois fini (`CONSERVATION_APRES_FIN_SECONDES`, `src/queue/names.ts`).
 */

export const FILE_GOOGLE_SHEETS = 'google-sheets';

export const schemaTravailSheets = z.object({
  tenantId: z.string().uuid(),
  workflowId: z.string().uuid().nullable(),
  nodeId: z.string().min(1).max(200),
  spreadsheetId: z.string().regex(/^[A-Za-z0-9_-]{10,200}$/),
  /** Le nom de la Sheet pour le journal, sinon son identifiant. */
  sheetNom: z.string().max(500),
  onglet: z.string().min(1).max(100),
  mode: z.enum(MODES_SHEETS),
  colonneTelephone: z.string().min(1).max(200),
  colonneEspace: z.string().min(1).max(200).nullable(),
  /** La clé de la ligne du contact : son téléphone en E.164, ou l'identifiant d'un visiteur du site (37 caractères). */
  telephone: z.string().min(2).max(64),
  nomEspace: z.string().max(500),
  /** Une valeur par en-tête, figée au passage, colonnes de repérage comprises. */
  cellules: z.array(z.object({ entete: z.string().min(1).max(200), valeur: z.string().max(50_000) })).min(1).max(40),
  /** Le premier essai : au-delà de 24 h de reprises, l'écriture échoue au journal. */
  premierEssai: horodatageIso(),
  /** Le nombre de reports pour cause de débit ou de Google occupé : il fixe le prochain délai. */
  reports: z.number().int().min(0).max(1000).default(0),
}).strict();

export type TravailSheets = z.infer<typeof schemaTravailSheets>;
