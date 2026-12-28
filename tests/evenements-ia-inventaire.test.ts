import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 🔴 DEUX SORTES DE LIGNES DANS `adresses_evenements` (0395) : les adresses d'un client, et les abonnements d'une IA. Une requête
 * qui oublierait la seconde montrerait un abonnement sur la page Webhooks, le compterait dans la limite de l'offre, ou servirait
 * un abonnement échu. Chaque requête sur la table dit donc ce qu'elle en fait : par la colonne, par le fragment qui la porte,
 * ou ici, avec sa raison.
 */
const ASSUMEES: Array<[RegExp, string]> = [
  [/^insert into adresses_evenements \(tenant_id, url, description/, 'la création d’une adresse du client : les colonnes de l’abonnement restent nulles'],
  [/^update adresses_evenements set active = false, maj_le = now\(\)/, 'la révocation d’une application coupe tout ce qu’elle a créé, abonnements compris'],
];

function fichiers(dossier: string): string[] {
  return readdirSync(dossier, { withFileTypes: true }).flatMap((e) => {
    const p = join(dossier, e.name);
    return e.isDirectory() ? fichiers(p) : /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

/** Les gabarits du fichier (sans commentaires) qui lisent ou écrivent la table, compactés. */
function requetes(source: string): string[] {
  const nu = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return (nu.match(/`[^`]*`/g) ?? []).map((g) => g.slice(1, -1).replace(/\s+/g, ' ').trim())
    .filter((g) => /\b(from|into|update|join)\s+adresses_evenements\b/.test(g));
}

const dit = (r: string): boolean => /ia_evenement|serviSql\(|RANG_SQL/.test(r) || ASSUMEES.some(([m]) => m.test(r));

describe('chaque requête sur adresses_evenements dit ce qu’elle fait des abonnements d’IA', () => {
  const vus = fichiers('src').map((f) => [f.replace(/\\/g, '/'), requetes(readFileSync(f, 'utf8'))] as const).filter(([, r]) => r.length > 0);

  it('la table ne se lit que dans ces trois fichiers', () => {
    expect(vus.map(([f]) => f).sort()).toEqual(['src/evenements/abonnements-ia.pg.ts', 'src/evenements/store.pg.ts', 'src/oauth/store.pg.ts']);
  });

  it.each(vus.flatMap(([f, rs]) => rs.map((r) => [f, r] as const)))('🔴 %s : %s', (_f, r) => { expect(dit(r)).toBe(true); });

  it('le relevé voit les requêtes, et une requête muette rougirait', () => {
    expect(vus.flatMap(([, r]) => r).length).toBeGreaterThanOrEqual(15);
    expect(dit('select count(*) from adresses_evenements where tenant_id = $1 and active')).toBe(false);
  });
});
