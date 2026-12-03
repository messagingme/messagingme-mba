import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * 🔴 UNE CONVERSATION VA À UNE PERSONNE OU À UN GROUPE, JAMAIS AUX DEUX (0334, `conversations_cible_unique_check`).
 *
 * La contrainte refuse en base (23514) toute écriture qui poserait une personne sur une conversation laissée à un groupe
 * sans vider le groupe : un écrivain oublié casserait donc en production le chemin qui l'emprunte (un scénario, une
 * campagne, une prise), sans qu'aucun test unitaire ne le voie (un faux magasin n'a pas la contrainte). Cet inventaire
 * lit chaque instruction SQL de `src/` qui pose `assigned_to` à autre chose que `null` et exige qu'elle nomme aussi
 * `assigned_group` : pour le vider, ou pour exiger qu'il soit déjà vide (`and assigned_group is null`).
 */
const RACINE = resolve(__dirname, '..');

function fichiersSrc(): string[] {
  return execFileSync('git', ['ls-files', 'src'], { cwd: RACINE, encoding: 'utf8' })
    .split('\n').filter((f) => f.endsWith('.ts'));
}

/** Chaque instruction SQL (gabarit entre accents graves) qui pose `assigned_to` à une valeur. */
function ecrivains(): Array<{ fichier: string; sql: string }> {
  const trouves: Array<{ fichier: string; sql: string }> = [];
  for (const f of fichiersSrc()) {
    const texte = readFileSync(join(RACINE, f), 'utf8');
    for (const m of texte.matchAll(/`([^`]*)`/g)) {
      const sql = m[1] ?? '';
      if (/\bset\b[^;]*\bassigned_to\s*=\s*(?!null\b)/i.test(sql)) trouves.push({ fichier: f, sql });
    }
  }
  return trouves;
}

describe('l’exclusivité personne ou groupe tient dans chaque écrivain', () => {
  it('la garde de la garde : l’inventaire trouve bien les écrivains connus', () => {
    const fichiers = new Set(ecrivains().map((e) => e.fichier));
    expect(fichiers.has('src/inbox/store.pg.ts')).toBe(true);
    expect(ecrivains().length).toBeGreaterThanOrEqual(5);
  });

  it('🔴 chaque instruction qui pose une personne nomme aussi le groupe', () => {
    const fautifs = ecrivains().filter((e) => !/\bassigned_group\b/.test(e.sql)).map((e) => `${e.fichier} : ${e.sql.replace(/\s+/g, ' ').slice(0, 120)}`);
    expect(fautifs, 'une écriture de `assigned_to` doit vider `assigned_group` (ou exiger qu’il soit vide)').toEqual([]);
  });
});
