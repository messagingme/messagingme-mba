import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * LES CONDITIONS QUE L'ÉDITEUR SAIT ÉCRIRE SONT CELLES QUE LE MOTEUR SAIT LIRE. L'éditeur recopie l'union `Clause` du
 * moteur (les deux builds ne partagent pas ce module), et rien ne comparait les deux listes.
 *
 * 🔴 CE QUI SE PASSE SI ELLES DIVERGENT, sans aucune erreur : une condition posée par Claude ou par l'API s'ouvre dans la
 * console sous un autre champ, et l'enregistrement automatique la remplace ; ou l'écran en propose une que le moteur
 * tient toujours pour fausse.
 */
const lire = (chemin: string): string => readFileSync(join(process.cwd(), chemin), 'utf8');
const EDITEUR = lire('web/components/ConditionBuilder.tsx');

/** Les `kind` de l'union `Clause` d'un fichier, triés. */
function kindsDe(source: string): string[] {
  const union = /export type Clause =([\s\S]*?)\nexport interface ConditionGroup/.exec(source)?.[1] ?? '';
  return [...union.matchAll(/\{ kind: '([a-z_]+)'/g)].map((m) => m[1]!).sort();
}

describe('les conditions de l’éditeur et celles du moteur', () => {
  it('🔴 les mêmes sortes de clauses des deux côtés', () => {
    const moteur = kindsDe(lire('src/workflow/conditions.ts'));
    // La lecture a bien trouvé l'union : deux listes vides seraient égales.
    expect(moteur).toEqual(expect.arrayContaining(['field', 'tag', 'pays', 'statut_conversation']));
    expect(kindsDe(EDITEUR)).toEqual(moteur);
  });

  it('les champs `systeme:` de la recette de Claude sont exactement ceux que l’éditeur propose sous « Système »', () => {
    const liste = /const CHAMPS_SYSTEME[^\n]*= \[([\s\S]*?)\n\];/.exec(EDITEUR)?.[1] ?? '';
    const proposes = [...liste.matchAll(/kind: '([a-z_]+)'/g)].map((m) => m[1]!).sort();
    // Ceux que la recette nomme `systeme:<kind>` : la même liste, tenue ici contre l'écran.
    const recette = [...lire('src/workflow/recette.ts').matchAll(/^export const CHAMP_[A-Z_]+ = 'systeme:([a-z_]+)';/gm)].map((m) => m[1]!).sort();
    expect(recette).toContain('statut_conversation');
    expect(proposes).toEqual(recette);
  });
});
