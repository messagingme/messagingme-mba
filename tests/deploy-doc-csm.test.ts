import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { filSchema } from '../src/csm/console/fil';

/**
 * LE RETOUR ARRIÈRE D'UNE IMAGE D'AVANT UN RÔLE DU FIL DU CSM (`DEPLOY.md`, relecture du lot 6 de la parité des deux CSM).
 * Une image d'avant un rôle ne relit pas une séance qui le porte : la commande ferme ces séances avant le retour. 🔴 `fil`
 * est en `jsonb` (`db/migrations/0356_csm_seances.sql`) : `fil::text like '%"role":"oui"%'` ne trouvait RIEN (le texte d'un
 * `jsonb` met une espace après les deux-points), la commande doit lire par `@>`, et nommer chaque rôle ajouté au fil.
 */
const DEPLOY = readFileSync(new URL('../DEPLOY.md', import.meta.url), 'utf8');
/** Les rôles du fil d'origine (lot 4, livraison 4.2), qu'une image de la console a toujours relus. */
const ROLES_D_ORIGINE = new Set(['client', 'csm', 'outil']);

describe('le retour arrière des séances du CSM, dans DEPLOY.md', () => {
  const roles = filSchema.element.options.map((o) => o.shape.role.value as string);

  it('🔴 la commande ferme les séances de CHAQUE rôle ajouté au fil, par `@>`, en une seule commande', () => {
    const ajoutes = roles.filter((r) => !ROLES_D_ORIGINE.has(r));
    expect(ajoutes.length).toBeGreaterThanOrEqual(3);
    const commande = DEPLOY.split('\n').find((l) => l.startsWith('update csm_seances set ouverte = false where ouverte and ('));
    expect(commande, 'la commande entière, sur sa ligne').toBeDefined();
    for (const r of ajoutes) expect(commande, r).toContain(`fil @> '[{"role":"${r}"}]'`);
  });

  it('🔴 jamais `fil::text like`, qui ne trouve rien sur un jsonb', () => {
    expect(DEPLOY).not.toMatch(/fil::text\s+like/);
  });
});
