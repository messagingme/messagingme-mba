import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rendreOutilsParFormule } from '../scripts/outils-par-formule';
import { ROUTES_V1 } from '../src/api/openapi/registre';
import { OUTILS } from '../src/mcp/outils';
import { DROITS, type Fonction, type Offre } from '../src/offres/offres';
import { ENDPOINTS } from '../web/lib/api-doc-endpoints';
import { FORMULE_DES_POINTS_API } from '../web/lib/formule-des-outils';
import { nombreOutilsMcp, nombrePointsApi } from '../web/lib/outils-par-formule';
import type { FormuleChoisie } from '../web/lib/questions-numero';

/** Les outils par formule (cartes du tunnel et tableau) : ce que la console annonce est ce que le serveur ouvre. */
describe('les outils MCP et les points d’API, formule par formule', () => {
  it('la table émise est à jour : sinon, `npm run offres:outils`', () => {
    expect(readFileSync(new URL('../web/lib/formule-des-outils.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')).toBe(rendreOutilsParFormule());
  });

  it('🔴 chaque nombre affiché est celui des outils que la grille des offres ouvre', () => {
    const FORMULES: ReadonlyArray<readonly [FormuleChoisie, Offre]> = [['free', 'base'], ['solo', 'solo'], ['pro', 'pro'], ['business', 'business'], ['entreprise', 'entreprise']];
    const ouvre = (o: Offre, f: Fonction | null | undefined): boolean => f == null || DROITS[o].fonctions.has(f);
    for (const [formule, offre] of FORMULES) {
      // Éteindre et déconnecter HubSpot restent ouverts à un espace redescendu, mais s'annoncent avec l'offre qui le relie.
      expect(nombreOutilsMcp(formule), formule).toBe(OUTILS.filter((o) => ouvre(offre, o.nom.includes('hubspot') ? 'hubspot' : o.fonction)).length);
      expect(nombrePointsApi(formule), formule).toBe(ROUTES_V1.filter((r) => ouvre(offre, r.fonction)).length);
    }
  });

  it('le tableau montre chaque point d’API : la doc les nomme comme le registre', () => {
    const documentes = new Set(ENDPOINTS.map((e) => `${e.methode} ${e.chemin}`));
    expect(Object.keys(FORMULE_DES_POINTS_API).filter((k) => !documentes.has(k as never))).toEqual([]);
  });
});
