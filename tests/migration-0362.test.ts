import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decouperInstructions, veutHorsTransaction } from '../src/db/migration-directives';
import { CAUSES_SANS_CORRECTION } from '../src/csm/suivi/correction';

/**
 * 0362 : la correction du suivi après séance (CSM virtuel, lot 6, livraison 6.2). Ce que seul le texte tient : dans une
 * transaction, sous un délai de verrou ; la liste fermée des causes, la MÊME que le code ; les constats d'avant passés à
 * `anterieur` AVANT les contraintes qui les jugent ; et les deux index partiels dont les requêtes reprennent le prédicat
 * mot pour mot (CLAUDE.md, un index partiel est un contrat avec une requête). Contre une vraie base :
 * `tests/integration/csm-corrections.integration.test.ts`.
 */
const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const SQL = lire('../db/migrations/0362_csm_suivis_correction.sql');
const SQL_0359 = lire('../db/migrations/0359_csm_suivis.sql');
const CORRECTIONS = lire('../src/csm/suivi/corrections.pg.ts');
const SUIVIS = lire('../src/csm/suivi/suivis.pg.ts');
const sansCommentaires = (t: string): string => t.split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join('\n');
const instructions = decouperInstructions(SQL).map(sansCommentaires).map((i) => i.replace(/\s+/g, ' ').replace(/;\s*$/, '').trim()).filter((i) => i !== '');
/** Une requête d'une méthode du magasin, espaces réduits. */
const requete = (source: string, methode: string): string => {
  const m = source.match(new RegExp(`async ${methode}\\([\\s\\S]*?\`([\\s\\S]*?)\``));
  return (m?.[1] ?? '').replace(/\s+/g, ' ');
};

describe('migration 0362', () => {
  it('🔴 dans une transaction, sous un délai de verrou, sans accent grave', () => {
    expect(veutHorsTransaction(SQL)).toBe(false);
    expect(SQL).not.toContain('`');
    expect(instructions[0]).toBe("set local lock_timeout = '5s'");
  });

  it('🔴 les colonnes de la correction : la cause, la page du oui (effacée sans casser le constat), le jeton, la marque', () => {
    const alter = instructions.find((i) => i.startsWith('alter table csm_suivis add column if not exists cause'))!;
    for (const c of [
      'add column if not exists cause text',
      'add column if not exists correction_id uuid references mises_en_ligne(id) on delete set null',
      'add column if not exists corrige_le timestamptz',
      'add column if not exists en_correction_depuis timestamptz',
      'add column if not exists jeton uuid',
      'add column if not exists tentatives smallint not null default 0',
      'add column if not exists proposition_le timestamptz',
    ]) expect(alter, c).toContain(c);
  });

  it('🔴 la liste fermée des causes est celle du code, et les constats d’avant passent à anterieur AVANT les contraintes', () => {
    const check = instructions.find((i) => i.includes('add constraint csm_suivis_cause_check'))!;
    const causes = [...check.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(causes).toEqual([...CAUSES_SANS_CORRECTION]);
    const conversion = instructions.indexOf("update csm_suivis set etat = 'sans_correction', cause = 'anterieur' where etat = 'a_corriger'");
    expect(conversion).toBeGreaterThan(0);
    for (const c of ['csm_suivis_cause_check', 'csm_suivis_cause_etat_check', 'csm_suivis_en_correction_check', 'csm_suivis_corrige_check']) {
      const drop = instructions.findIndex((i) => i.endsWith(`drop constraint if exists ${c}`));
      const add = instructions.findIndex((i) => i.includes(`add constraint ${c} `));
      expect(drop, c).toBeGreaterThan(conversion);
      expect(add, c).toBe(drop + 1);
    }
    expect(instructions).toContain("alter table csm_suivis add constraint csm_suivis_cause_etat_check check ((etat = 'sans_correction') = (cause is not null))");
  });

  it('🔴 une correction en cours par espace : l’index unique partiel, que la réclamation reconnaît par son nom', () => {
    expect(instructions).toContain(
      "create unique index if not exists csm_suivis_une_correction_par_espace on csm_suivis (tenant_id) where etat = 'en_correction'",
    );
    expect(CORRECTIONS).toContain("const UNE_CORRECTION_PAR_ESPACE = 'csm_suivis_une_correction_par_espace'");
    expect(instructions).toContain('create index if not exists csm_suivis_corrections on csm_suivis (correction_id) where correction_id is not null');
  });

  it('🔴 les requêtes reprennent mot pour mot le prédicat de leur index partiel', () => {
    // Les constats à corriger : l'index de la 6.1.
    expect(SQL_0359).toContain("create index if not exists csm_suivis_a_corriger on csm_suivis (constate_le) where etat = 'a_corriger';");
    expect(requete(CORRECTIONS, 'aCorriger')).toContain("where etat = 'a_corriger'");
    expect(requete(CORRECTIONS, 'aCorriger')).toContain('order by s.constate_le');
    // Les séances coupées, et l'espace qui a une correction en cours : l'index unique partiel.
    expect(requete(CORRECTIONS, 'reprendre')).toContain("where etat = 'en_correction'");
    expect(requete(CORRECTIONS, 'aCorriger')).toContain("e.etat = 'en_correction'");
    // Une mise en ligne qui est une correction : l'index des corrections, sur ses deux branches.
    expect(requete(SUIVIS, 'aControler').match(/not exists \(select 1 from csm_suivis c where c\.correction_id = m\.id\)/g)).toHaveLength(2);
  });
});
