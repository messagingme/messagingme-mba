import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lireFicheDuDepot } from './fiches';

/**
 * Une fiche du mode d'emploi, lue telle qu'elle est dans le dépôt, pour qu'une source citée par le bot d'aide s'ouvre
 * dans la console, et pour le CSM de la console, qui la lit à la demande (`lire_fiche`). Le fichier, et non la table : la
 * table en garde des MORCEAUX réécrits pour le rappel (`decouperFiche`), le fichier est la fiche. Il est dans l'image
 * (`COPY docs/aide`, `Dockerfile`).
 */
const DOSSIER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'aide', 'fiches');

/**
 * Le nom d'un fichier de fiche. Tout le reste (`..`, `/`, `\`, une majuscule) est refusé avant de toucher au disque. Le
 * schéma de `lire_fiche` l'annonce au CSM de la console (`src/csm/console/outils.ts`), avec sa longueur.
 */
export const CLE_FICHE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** La plus longue clé de fiche qui se lit. */
export const CLE_FICHE_MAX = 120;

/**
 * La fiche, dans la langue demandée quand sa traduction existe (seules les fiches publiques en ont une), sinon en
 * français. `null` : clé mal formée ou fiche inconnue.
 */
export async function lireFicheAide(cle: string, langue: 'fr' | 'en'): Promise<{ titre: string; corps: string } | null> {
  if (cle.length > CLE_FICHE_MAX || !CLE_FICHE.test(cle)) return null;
  const chemins = langue === 'en' ? [join(DOSSIER, 'en', `${cle}.md`), join(DOSSIER, `${cle}.md`)] : [join(DOSSIER, `${cle}.md`)];
  for (const chemin of chemins) {
    try {
      const f = lireFicheDuDepot(`${cle}.md`, await readFile(chemin, 'utf8'));
      return { titre: f.titre, corps: f.corps };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }
  return null;
}

/** Une fiche de l'index : sa clé (son nom de fichier) et son titre. */
export interface FicheIndexee { cle: string; titre: string }

let indexLu: ReadonlyArray<FicheIndexee> | null = null;

/**
 * Les fiches françaises du disque (jamais celles de `en/`), sous leur clé et leur titre, triées par clé : l'index que le
 * CSM de la console lit avant une fiche (`lire_fiche`, parité des deux CSM, lot 2). Gardé pour la vie du processus, les
 * fiches ne changeant qu'avec l'image ; une lecture qui échoue ne se garde pas, la suivante la refait.
 */
export async function indexDesFiches(): Promise<ReadonlyArray<FicheIndexee>> {
  if (indexLu !== null) return indexLu;
  const noms = (await readdir(DOSSIER, { withFileTypes: true }))
    .filter((e) => e.isFile() && e.name.endsWith('.md')).map((e) => e.name).sort();
  const fiches = await Promise.all(noms.map(async (nom) => {
    const f = lireFicheDuDepot(nom, await readFile(join(DOSSIER, nom), 'utf8'));
    return { cle: f.cle, titre: f.titre };
  }));
  indexLu = fiches;
  return indexLu;
}
