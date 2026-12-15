import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';

/**
 * L'INVENTAIRE DU BUDGET MENSUEL DES MESSAGES WHATSAPP (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md,
 * lot 2) : ce qu'aucun compilateur ne voit.
 */
const RACINE = resolve(__dirname, '..');
const lire = (f: string): string => readFileSync(join(RACINE, f), 'utf8');

describe('l’inventaire du budget mensuel des messages WhatsApp', () => {
  it('🔴 l’index partiel de la franchise est un contrat avec SA requête : le prédicat de l’un est le where de l’autre', () => {
    const migration = lire('db/migrations/0358_budget_messages_meta.sql');
    expect(migration).toContain("on budget_meta_reservations (phone_number_id, cree_le) where categorie = 'service' and etat <> 'rendu';");
    const store = lire('src/budget-meta/budget.pg.ts');
    const requete = store.slice(store.indexOf('async serviceDuMois'), store.indexOf('async espaceDuNumero'));
    expect(requete).toContain('where phone_number_id = $1');
    expect(requete).toContain("and categorie = 'service' and etat <> 'rendu'");
  });

  it('🔴 les tables du budget ne s’écrivent et ne se lisent que par son magasin : la ligne de crédit n’en dépend pas', () => {
    const sortie = execFileSync('git', ['grep', '--untracked', '-l', '-E', 'budget_meta_reservations|budgets_messages_meta', '--', 'src'], { cwd: RACINE, encoding: 'utf8' });
    const fichiers = sortie.split('\n').filter((l) => l !== '');
    expect(fichiers).toEqual(['src/budget-meta/budget.pg.ts']);
  });
});
