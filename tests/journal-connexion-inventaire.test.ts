import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * « `marquerConnexion` EST LE POINT UNIQUE DE TOUTE SESSION D'ESPACE QUI S'OUVRE » (lot J1), tenu par un inventaire
 * (lot J2) : chaque fichier de `src/` qui signe une session (`signSession(`) ou marque une connexion, avec le nombre de
 * chacun. Un `signSession(` ajouté ailleurs fait échouer ce test : il faut alors dire s'il ouvre une connexion (et
 * appeler `marquerConnexion`) ou pourquoi il n'en est pas une, ici, avec sa raison.
 */
const ATTENDU: Record<string, { signe: number; marque: number; raison: string }> = {
  'src/auth/routes.ts': {
    signe: 6, marque: 4,
    raison: 'mot de passe, choix d’un espace, Google, invitation acceptée : signée et marquée ; Google à l’inscription : '
      + 'marquée à la création du compte (`entree-google.ts`) ; mot de passe changé : la session de celui qui vient de le '
      + 'changer, re-signée après la chute des autres, n’est pas une connexion',
  },
  'src/auth/entree-google.ts': { signe: 0, marque: 1, raison: 'le compte créé par Google, marqué une fois, à sa création' },
  'src/auth/mfa-routes.ts': {
    signe: 1, marque: 0,
    raison: 'second facteur retiré : la session re-signée de celui qui vient de le retirer, pas une connexion',
  },
  'src/http/espaces.ts': { signe: 1, marque: 1, raison: 'le changement d’espace ouvre une session dans l’autre espace' },
  'src/index.ts': {
    signe: 1, marque: 0,
    raison: 'l’observation d’un espace par Messaging Me (lecture seule), tracée par `ops.espace_observe`',
  },
};

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const chemin = join(dossier, nom);
    return statSync(chemin).isDirectory() ? fichiers(chemin) : chemin.endsWith('.ts') ? [chemin] : [];
  });
}

const compter = (texte: string, motif: RegExp): number => (texte.match(motif) ?? []).length;

describe('🔴 inventaire des sessions qui s’ouvrent (lot J2)', () => {
  it('chaque `signSession(` et chaque `marquerConnexion(` de src/ est à sa place, avec sa raison', () => {
    const racine = process.cwd();
    const vu: Record<string, { signe: number; marque: number }> = {};
    for (const chemin of fichiers(join(racine, 'src'))) {
      const texte = readFileSync(chemin, 'utf8');
      // Les définitions ne comptent pas : seuls les appels ouvrent une session ou la marquent.
      const signe = compter(texte, /\bsignSession\(/g) - compter(texte, /function signSession\(/g);
      const marque = compter(texte, /\bmarquerConnexion\(/g) - compter(texte, /function marquerConnexion\(/g);
      if (signe > 0 || marque > 0) vu[relative(racine, chemin).split(sep).join('/')] = { signe, marque };
    }
    const attendu = Object.fromEntries(Object.entries(ATTENDU).map(([f, { signe, marque }]) => [f, { signe, marque }]));
    expect(vu).toEqual(attendu);
  });
});
