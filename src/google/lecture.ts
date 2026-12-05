import type { RetryOpts } from '../meta/http';
import type { HttpGoogle } from './http';
import { ConnexionGoogleRefusee, type JetonsGoogle } from './oauth';
import { JetonGoogleExpire, MOTIF_ID_SHEET, SheetInaccessible, lireEntetesDesOnglets, lireOnglets } from './sheets';
import type { PgConnexionsGoogle } from './connexions.pg';

/**
 * LES LECTURES DE GOOGLE AU NOM D'UN ESPACE, partagées par les routes de la carte (`src/http/integration-google-sheets.ts`)
 * et l'outil de Claude (`src/mcp/outils-google-sheets.ts`) : le jeton d'accès de la connexion de l'espace, ses refus, et
 * les onglets d'une Sheet choisie. Un seul chemin : un refus de Google marque la connexion refusée, d'où qu'il vienne.
 */

/**
 * L'instance sait-elle connecter un compte Google ? Le chiffrement, le client OAuth (identifiant et secret) et les deux
 * valeurs publiques du sélecteur. Le MÊME calcul pour la carte et l'outil de Claude.
 */
export function googleSheetsDisponible(o: {
  chiffrementPret: boolean; clientId: string; clientSecret: string; cleApi: string; numeroProjet: string;
}): boolean {
  return o.chiffrementPret && o.clientId !== '' && o.clientSecret !== '' && o.cleApi !== '' && o.numeroProjet !== '';
}

/** Les onglets lus pour le panneau de l'action : au-delà, une Sheet n'est plus un fichier de suivi. */
export const ONGLETS_MAX = 50;

export interface DepsLectureGoogle {
  /** Le MÊME magasin que la carte, passé ENTIER : ses méthodes lisent `this`. */
  magasin: Pick<PgConnexionsGoogle, 'connexion' | 'refuser' | 'sheet'>;
  /** Les jetons d'accès de CE processus (un cache par processus). */
  jetons: JetonsGoogle;
  http: HttpGoogle;
  dechiffrer(chiffre: string): string;
  retry?: RetryOpts;
}

export type IssueGoogle<T> = { ok: true; valeur: T } | { ok: false; statut: number; message: string };

const RETIRE = 'Google a retiré l’accès de ce compte : reconnectez-le.';

/**
 * Un geste qui appelle Google avec le jeton de la connexion de l'espace. Un jeton d'accès qui ne vaut plus s'oublie et
 * se redemande une fois ; un refus du jeton de rafraîchissement marque la connexion refusée.
 */
export async function avecJetonGoogle<T>(
  deps: DepsLectureGoogle, tenant: string, geste: (jeton: string) => Promise<T>,
): Promise<IssueGoogle<T>> {
  const connexion = await deps.magasin.connexion(tenant);
  if (!connexion) return { ok: false, statut: 409, message: 'Aucun compte Google n’est connecté à cet espace.' };
  if (connexion.etat === 'refuse') return { ok: false, statut: 409, message: RETIRE };
  const clair = deps.dechiffrer(connexion.jetonChiffre);
  try {
    try {
      return { ok: true, valeur: await geste(await deps.jetons.jetonAcces(clair)) };
    } catch (e) {
      if (!(e instanceof JetonGoogleExpire)) throw e;
      deps.jetons.oublier(clair);
      return { ok: true, valeur: await geste(await deps.jetons.jetonAcces(clair)) };
    }
  } catch (e) {
    if (e instanceof ConnexionGoogleRefusee) {
      await deps.magasin.refuser(tenant, connexion.jetonChiffre);
      return { ok: false, statut: 409, message: RETIRE };
    }
    if (e instanceof SheetInaccessible) {
      return { ok: false, statut: 404, message: 'Cette Sheet n’est pas accessible avec ce compte Google : choisissez-la dans le sélecteur.' };
    }
    return { ok: false, statut: 502, message: 'Google ne répond pas : réessayez dans un instant.' };
  }
}

/**
 * Les onglets d'une Sheet choisie DANS CET espace et la première ligne de chacun (leurs en-têtes). L'identifiant d'une
 * Sheet d'un autre espace ne mène à rien : 404 avant tout appel à Google.
 */
export async function ongletsDeLaSheet(
  deps: DepsLectureGoogle, tenant: string, id: string,
): Promise<IssueGoogle<Array<{ onglet: string; entetes: string[] }>>> {
  if (!MOTIF_ID_SHEET.test(id) || !(await deps.magasin.sheet(tenant, id))) {
    return { ok: false, statut: 404, message: 'Cette Sheet n’est pas choisie dans cet espace.' };
  }
  return avecJetonGoogle(deps, tenant, async (jeton) => {
    const { onglets } = await lireOnglets(deps.http, jeton, id, deps.retry);
    return lireEntetesDesOnglets(deps.http, jeton, id, onglets.slice(0, ONGLETS_MAX), deps.retry);
  });
}
