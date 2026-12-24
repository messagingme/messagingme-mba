import type { ActionSheets } from '../workflow/engine';
import type { JournalAppels } from '../agent/catalog';
import type { TravailSheets } from './travail';
import { estAdresseDeVisiteur } from '../crm/identity';

/**
 * L'ÉCRITURE DANS GOOGLE SHEETS, AU PASSAGE D'UN PARCOURS (intégration Google Sheets, tâche 5 du plan
 * `2026-12-04-integration-google-sheets.md`) : la dépendance `ecrireDansSheets` de l'exécuteur. Elle vérifie l'offre et la
 * Sheet, FIGE les valeurs du moment (les champs de la fiche, le dernier résumé, le téléphone, le nom de l'espace, la date)
 * et enfile le travail ; l'écriture chez Google se fait dans le worker (`travail-ecriture.ts`), le parcours n'attend pas.
 *
 * 🔴 La colonne de repérage reçoit TOUJOURS le téléphone, et celle de l'espace son nom, même quand l'action ne les liste
 * pas : sans eux, une ligne ajoutée ne se retrouverait jamais, et chaque passage en ajouterait une.
 * 🔴 Un refus (espace sans la console, Sheet non choisie dans l'espace) va au journal des erreurs système et n'enfile
 * rien : un scénario copié d'un autre espace ou un espace redescendu en Base n'écrit jamais dans une Sheet qu'il n'a pas.
 */
export interface DepsEcritureSheetsScenario {
  /** L'espace a-t-il la console (Pro et au-delà) ? */
  aLaConsole(tenantId: string): Promise<boolean>;
  /** La Sheet est-elle choisie DANS cet espace (Tools > Intégrations > Google Sheets) ? */
  sheetChoisie(tenantId: string, spreadsheetId: string): Promise<boolean>;
  /** Le téléphone du contact en E.164 (`null` : sa fiche n'en porte pas) et les valeurs de ses champs, `null` pour un inconnu. */
  contact(tenantId: string, waId: string): Promise<{ telephone: string | null; champs: Record<string, unknown> } | null>;
  /** Le résumé de la dernière analyse de la conversation, `null` sans analyse. */
  resume(tenantId: string, waId: string): Promise<string | null>;
  nomEspace(tenantId: string): Promise<string>;
  fuseau(tenantId: string): Promise<string>;
  enfiler(travail: TravailSheets): Promise<void>;
  journal: Pick<JournalAppels, 'ouvrir' | 'clore'>;
  maintenant?: () => Date;
}

/** Une ligne du journal des erreurs système, au nom de la Sheet, sans aucune donnée du contact. */
export async function noterEchecSheets(
  journal: Pick<JournalAppels, 'ouvrir' | 'clore'>, tenantId: string, sheet: string, onglet: string, statut: 'refuse' | 'erreur_outil',
  erreur: string,
): Promise<void> {
  try {
    const id = await journal.ouvrir({
      tenantId, sessionId: null, toolId: null, toolName: `Google Sheets : ${sheet}`.slice(0, 200), origin: 'scenario',
      argsRediges: { onglet }, source: 'scenario',
    });
    await journal.clore({ tenantId, id, status: statut, dureeMs: 0, erreur: erreur.slice(0, 500) });
  } catch {
    // Un journal muet ne doit pas faire échouer le parcours.
  }
}

/** La date d'écriture, lisible dans la Sheet : « 05/12/2026 14:30 », dans le fuseau de l'espace. */
export function dateLisible(instant: Date, fuseau: string): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', { timeZone: fuseau, dateStyle: 'short', timeStyle: 'short' }).format(instant);
  } catch {
    return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }).format(instant);
  }
}

const texteDe = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'string' ? v : String(v));

export function creerEcritureSheetsScenario(deps: DepsEcritureSheetsScenario) {
  return async (tenantId: string, waId: string, action: ActionSheets, ou: { workflowId: string | null; nodeId: string }): Promise<void> => {
    const sheet = action.spreadsheetNom ?? action.spreadsheetId;
    if (!(await deps.aLaConsole(tenantId))) {
      await noterEchecSheets(deps.journal, tenantId, sheet, action.onglet, 'refuse', 'L’écriture dans Google Sheets demande l’offre Pro : rien n’a été écrit.');
      return;
    }
    if (!(await deps.sheetChoisie(tenantId, action.spreadsheetId))) {
      await noterEchecSheets(deps.journal, tenantId, sheet, action.onglet, 'refuse',
        'Cette Sheet n’est pas choisie dans cet espace (Tools > Intégrations > Google Sheets) : rien n’a été écrit.');
      return;
    }
    const contact = await deps.contact(tenantId, waId);
    // Un contact supprimé pendant le parcours : rien à écrire, et rien à dire.
    if (contact === null) return;
    // La clé de sa ligne : son téléphone, ou l'identifiant d'un visiteur du site, qui n'en a pas. Sans l'un ni l'autre (un
    // contact connu par son seul identifiant Meta), aucune ligne ne pourrait se retrouver : rien.
    const cle = contact.telephone ?? (estAdresseDeVisiteur(waId) ? waId : null);
    if (cle === null) return;
    const maintenant = (deps.maintenant ?? (() => new Date()))();
    const calculs = new Set(action.colonnes.flatMap((c) => (c.source.type === 'calcul' ? [c.source.valeur] : [])));
    const resume = calculs.has('resume') ? (await deps.resume(tenantId, waId)) ?? '' : '';
    const nomEspace = calculs.has('nom_espace') || action.colonneEspace !== null ? await deps.nomEspace(tenantId) : '';
    const date = calculs.has('date_ecriture') ? dateLisible(maintenant, await deps.fuseau(tenantId)) : '';
    const valeur = (c: ActionSheets['colonnes'][number]): string => {
      const s = c.source;
      if (s.type === 'texte') return s.valeur;
      if (s.type === 'champ') return texteDe(contact.champs[s.cle]);
      if (s.valeur === 'telephone') return cle;
      if (s.valeur === 'resume') return resume;
      if (s.valeur === 'nom_espace') return nomEspace;
      return date;
    };
    const cellules = new Map<string, string>(action.colonnes.map((c) => [c.entete, valeur(c)]));
    // Les colonnes de repérage, toujours écrites : la ligne doit pouvoir se retrouver au prochain passage.
    cellules.set(action.colonneTelephone, cle);
    if (action.colonneEspace !== null) cellules.set(action.colonneEspace, nomEspace);
    await deps.enfiler({
      tenantId, workflowId: ou.workflowId, nodeId: ou.nodeId, spreadsheetId: action.spreadsheetId, sheetNom: sheet, onglet: action.onglet,
      mode: action.mode, colonneTelephone: action.colonneTelephone, colonneEspace: action.colonneEspace, telephone: cle,
      nomEspace, cellules: [...cellules].map(([entete, v]) => ({ entete, valeur: v })), premierEssai: maintenant.toISOString(), reports: 0,
    });
  };
}
