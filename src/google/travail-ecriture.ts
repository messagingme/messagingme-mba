import type { RetryOpts } from '../meta/http';
import type { CompteurDebit } from '../db/debit';
import type { JournalAppels } from '../agent/catalog';
import { journaliser } from '../lib/journal';
import type { ConnexionGoogle } from './connexions.pg';
import { GoogleRejouable, type HttpGoogle } from './http';
import { ConnexionGoogleRefusee, GoogleEnPanne, type JetonsGoogle } from './oauth';
import { GoogleOccupe, JetonGoogleExpire, OngletIntrouvable, SheetInaccessible, ajouterLigne, ecrireCellules, lireColonnes, lireEntetes } from './sheets';
import { positionsDesEntetes, trouverLigne } from './reperage';
import { noterEchecSheets } from './ecriture-scenario';
import type { TravailSheets } from './travail';

/**
 * LE TRAVAIL D'ÉCRITURE D'UNE LIGNE (intégration Google Sheets, tâche 6 du plan `2026-12-04-integration-google-sheets.md`),
 * dans le worker : les en-têtes relus, la ligne du contact cherchée, puis l'ajout ou l'écriture des SEULES cellules reliées.
 *
 * 🔴 UNE SHEET À LA FOIS, TOUS ESPACES CONFONDUS : deux écritures du même contact dans la même seconde, ou deux campus sur
 * la même Sheet, ne font jamais deux lignes pour la même clé. Le verrou consultatif se PREND sans attendre : déjà tenu, le
 * travail se reporte de quelques secondes, plutôt que d'attendre en tenant une connexion du pool.
 * 🔴 LE DÉBIT DE GOOGLE : 60 lectures et 60 écritures par minute et par compte Google, 300 pour notre projet, comptées
 * avant d'appeler (`compteurs_debit`). Plafond atteint ou 429 : le travail se reporte, avec un délai croissant, tant que le
 * premier essai a moins de 24 h ; au-delà, ou sur un refus définitif (Sheet inaccessible, onglet ou en-tête introuvable,
 * compte refusé), l'échec va au journal des erreurs système, nommé, et rien n'est écrit ailleurs dans la Sheet.
 */
export const LECTURES_PAR_MINUTE_COMPTE = 60;
export const ECRITURES_PAR_MINUTE_COMPTE = 60;
export const APPELS_PAR_MINUTE_PROJET = 300;
export const REPRISES_MAX_MS = 24 * 3_600_000;
/** Le report d'un travail dont la Sheet est déjà verrouillée par une autre écriture. */
export const REPORT_VERROU_MS = 3_000;

export type IssueEcriture = 'ecrit' | 'rien' | 'reporte' | 'echec';

export interface DepsTravailSheets {
  /** Tient le verrou de la Sheet (tous espaces) le temps de `fn`, s'il est libre ; sinon rend `{ pris: false }`. */
  sousVerrouDeLaSheet<T>(spreadsheetId: string, fn: () => Promise<T>): Promise<{ pris: true; valeur: T } | { pris: false }>;
  connexion(tenantId: string): Promise<ConnexionGoogle | null>;
  refuserConnexion(tenantId: string, jetonChiffre: string): Promise<unknown>;
  sheetChoisie(tenantId: string, spreadsheetId: string): Promise<boolean>;
  aLaConsole(tenantId: string): Promise<boolean>;
  dechiffrer(chiffre: string): string;
  jetons: JetonsGoogle;
  http: HttpGoogle;
  debit: Pick<CompteurDebit, 'compter'>;
  reenfiler(travail: TravailSheets, quand: Date): Promise<void>;
  journal: Pick<JournalAppels, 'ouvrir' | 'clore'>;
  retry?: RetryOpts;
}

/** Le délai d'un report : 1, 2, 4… minutes, plafonné à 30, ou ce que Google demande s'il en demande plus. */
export function delaiDeReport(reports: number, demandeMs?: number): number {
  const croissant = Math.min(30, 2 ** Math.min(reports, 5)) * 60_000;
  return Math.max(croissant, demandeMs ?? 0);
}

class Echec extends Error {
  constructor(readonly statut: 'refuse' | 'erreur_outil', message: string) { super(message); }
}

export async function ecrireLigne(deps: DepsTravailSheets, travail: TravailSheets, maintenant: Date): Promise<IssueEcriture> {
  const t = travail;
  const echouer = async (statut: 'refuse' | 'erreur_outil', message: string): Promise<IssueEcriture> => {
    await noterEchecSheets(deps.journal, t.tenantId, t.sheetNom, t.onglet, statut, message);
    return 'echec';
  };
  const reporter = async (delaiMs: number, compte = true): Promise<IssueEcriture> => {
    const quand = new Date(maintenant.getTime() + delaiMs);
    if (quand.getTime() - Date.parse(t.premierEssai) > REPRISES_MAX_MS) {
      return echouer('erreur_outil', 'Google n’a pas accepté l’écriture pendant 24 heures : rien n’a été écrit.');
    }
    await deps.reenfiler({ ...t, reports: compte ? t.reports + 1 : t.reports }, quand);
    return 'reporte';
  };

  // L'offre, la Sheet et la connexion se relisent : entre le passage du parcours et l'écriture, l'espace a pu changer.
  if (!(await deps.aLaConsole(t.tenantId))) return echouer('refuse', 'L’écriture dans Google Sheets demande l’offre Pro : rien n’a été écrit.');
  if (!(await deps.sheetChoisie(t.tenantId, t.spreadsheetId))) {
    return echouer('refuse', 'Cette Sheet n’est plus choisie dans cet espace (Tools > Intégrations > Google Sheets) : rien n’a été écrit.');
  }
  const connexion = await deps.connexion(t.tenantId);
  if (connexion === null || connexion.etat === 'refuse') {
    return echouer('erreur_outil', 'Le compte Google de l’espace est déconnecté ou refusé : reconnectez-le dans Tools > Intégrations > Google Sheets.');
  }

  // Le débit, compté avant d'appeler : une mise à jour lit les en-têtes puis la colonne de repérage, un ajout les en-têtes.
  const lectures = t.mode === 'ajouter' ? 1 : 2;
  const compte = connexion.email.toLowerCase();
  const verdict = await deps.debit.compter([
    { cle: `google.lectures|${compte}`, dureeMs: 60_000, max: LECTURES_PAR_MINUTE_COMPTE, pas: lectures },
    { cle: `google.ecritures|${compte}`, dureeMs: 60_000, max: ECRITURES_PAR_MINUTE_COMPTE },
    { cle: 'google.projet', dureeMs: 60_000, max: APPELS_PAR_MINUTE_PROJET, pas: lectures + 1 },
  ]);
  if (!verdict.accepte) {
    const fin = Math.max(...verdict.fenetres.filter((f) => f.pleine).map((f) => f.finMs), verdict.maintenantMs);
    // Le plafond se rouvre à la minute suivante : pas un délai croissant, et ce report ne compte pas.
    return reporter(Math.max(1_000, fin - verdict.maintenantMs) + Math.floor(Math.random() * 2_000), false);
  }

  const clair = deps.dechiffrer(connexion.jetonChiffre);
  const ecrire = async (): Promise<IssueEcriture> => {
    const essayer = async (jeton: string): Promise<IssueEcriture> => {
      const voulus = [...new Set([...t.cellules.map((c) => c.entete), t.colonneTelephone, ...(t.colonneEspace ? [t.colonneEspace] : [])])];
      const reperes = positionsDesEntetes(await lireEntetes(deps.http, jeton, t.spreadsheetId, t.onglet, deps.retry), voulus);
      if (!reperes.ok) throw new Echec('erreur_outil', `L’en-tête « ${reperes.manquant} » est introuvable dans l’onglet « ${t.onglet} » : rien n’a été écrit.`);
      const cellules = new Map(t.cellules.map((c) => [reperes.positions.get(c.entete)!, c.valeur]));
      if (t.mode === 'ajouter') {
        await ajouterLigne(deps.http, jeton, t.spreadsheetId, t.onglet, cellules, deps.retry);
        return 'ecrit';
      }
      const colonnes = [reperes.positions.get(t.colonneTelephone)!, ...(t.colonneEspace ? [reperes.positions.get(t.colonneEspace)!] : [])];
      const [colTelephone, colEspace] = await lireColonnes(deps.http, jeton, t.spreadsheetId, t.onglet, colonnes, deps.retry);
      const ligne = trouverLigne(colTelephone ?? [], t.colonneEspace ? (colEspace ?? []) : null, t.telephone, t.colonneEspace ? t.nomEspace : null);
      if (ligne !== null) {
        await ecrireCellules(deps.http, jeton, t.spreadsheetId, t.onglet, ligne.ligne, cellules, deps.retry);
        if (ligne.doublons > 0) {
          journaliser('warn', 'google_sheets_doublons', { tenantId: t.tenantId, onglet: t.onglet, ligne: ligne.ligne, doublons: ligne.doublons });
        }
        return 'ecrit';
      }
      if (t.mode === 'mettre_a_jour') return 'rien';
      await ajouterLigne(deps.http, jeton, t.spreadsheetId, t.onglet, cellules, deps.retry);
      return 'ecrit';
    };
    try {
      return await essayer(await deps.jetons.jetonAcces(clair));
    } catch (e) {
      // Un jeton d'accès gardé qui ne vaut plus : oublié, redemandé une fois.
      if (!(e instanceof JetonGoogleExpire)) throw e;
      deps.jetons.oublier(clair);
      return essayer(await deps.jetons.jetonAcces(clair));
    }
  };

  try {
    const sous = await deps.sousVerrouDeLaSheet(t.spreadsheetId, ecrire);
    // Une autre écriture tient la Sheet : ce travail repasse dans quelques secondes, sans compter comme un report.
    if (!sous.pris) return reporter(REPORT_VERROU_MS + Math.floor(Math.random() * 2_000), false);
    return sous.valeur;
  } catch (e) {
    if (e instanceof Echec) return echouer(e.statut, e.message);
    if (e instanceof ConnexionGoogleRefusee) {
      await deps.refuserConnexion(t.tenantId, connexion.jetonChiffre);
      return echouer('erreur_outil', 'Google a retiré l’accès du compte de l’espace : reconnectez-le dans Tools > Intégrations > Google Sheets.');
    }
    if (e instanceof SheetInaccessible) {
      return echouer('erreur_outil', 'La Sheet n’est plus accessible avec le compte Google de l’espace (supprimée, ou plus partagée) : rien n’a été écrit.');
    }
    if (e instanceof OngletIntrouvable) return echouer('erreur_outil', `L’onglet « ${e.onglet} » est introuvable dans la Sheet : rien n’a été écrit.`);
    if (e instanceof GoogleOccupe || e instanceof GoogleRejouable) return reporter(delaiDeReport(t.reports, e.retryAfterMs));
    // Un client OAuth mal posé, une réponse illisible : rejoué, puis au journal au bout de 24 h, comme une panne.
    if (e instanceof GoogleEnPanne) return reporter(delaiDeReport(t.reports));
    throw e;
  }
}
