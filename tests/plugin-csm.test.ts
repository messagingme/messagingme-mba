import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { DOSSIER_DU_CSM, dossierDuCsm } from '../scripts/plugin/generer';
import { fichiersDuCsm } from '../scripts/csm/consigne';
import { CATALOGUE } from '../src/csm/catalogue';

/**
 * LA COMPÉTENCE DU CSM DANS LE PLUGIN (livraison 9 du lot 2 du CSM virtuel) : `plugin/skills/accompagner/`, générée
 * depuis `src/csm/` par `npm run plugin:generer`. Le dossier `plugin/` part tel quel dans le dépôt public : ce qui y
 * traîne s'installe chez tout le monde, et une méthode retouchée sans régénérer ne partirait pas.
 */
const PLUGIN = resolve(__dirname, '..', 'plugin');
const lister = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? lister(join(d, n)) : [join(d, n)]));

describe('la compétence du CSM dans le plugin', () => {
  it('🔴 chaque fichier de la compétence est sur le disque, égal au caractère près (npm run plugin:generer)', () => {
    expect(dossierDuCsm().map((f) => f.chemin)).toContain(`${DOSSIER_DU_CSM}/SKILL.md`);
    for (const f of dossierDuCsm()) expect(readFileSync(resolve(PLUGIN, f.chemin), 'utf8'), f.chemin).toBe(f.contenu);
  });

  it('🔴 le SKILL.md PUBLIÉ tient sous 20 000 caractères et 500 lignes (lot 4 de la parité)', () => {
    // `tests/csm-methode.test.ts` mesure la compétence générée sans le Solo (la configuration du poste) ; la publiée le
    // nomme dans la ligne des offres (`soloEnVente`, lot 3), donc pèse plus : c'est elle que Claude Code charge.
    const skill = dossierDuCsm().find((f) => f.chemin === `${DOSSIER_DU_CSM}/SKILL.md`)!.contenu;
    expect(skill.length).toBeLessThan(20_000);
    expect(skill.split('\n').length).toBeLessThan(500);
  });

  it('🔴 aucun fichier de plus : le fichier d’un besoin retiré partirait chez tout le monde', () => {
    const attendus = new Set(dossierDuCsm().map((f) => f.chemin));
    for (const f of lister(resolve(PLUGIN, DOSSIER_DU_CSM))) expect(attendus.has(relative(PLUGIN, f).replace(/\\/g, '/')), f).toBe(true);
  });

  it('🔴 seuls des besoins RELUS se publient, tous ceux qui le sont, et jamais un premier jet', () => {
    // Un besoin ajouté en premier jet reste hors de la compétence publiée sans rougir la CI : elle porte les relus seuls.
    const relus = CATALOGUE.filter((b) => b.etat === 'relu').map((b) => `${DOSSIER_DU_CSM}/besoins/${b.id}.md`);
    expect(relus.length).toBeGreaterThan(0);
    const besoins = dossierDuCsm().filter((f) => f.chemin.startsWith(`${DOSSIER_DU_CSM}/besoins/`)).map((f) => f.chemin);
    expect(besoins.sort()).toEqual([...relus].sort());
    // La compétence d'essai, elle, ajoute les premiers jets : la publiée n'en est jamais une.
    const essai = fichiersDuCsm({ premiersJets: true }).map((f) => f.chemin);
    for (const b of CATALOGUE.filter((x) => x.etat === 'premier_jet')) expect(essai, b.id).toContain(`besoins/${b.id}.md`);
  });

  it('🔴 aucune clé ni aucun secret dans la compétence (une clé d’API ou d’OAuth, un secret de webhook)', () => {
    for (const f of dossierDuCsm()) expect(f.contenu, f.chemin).not.toMatch(/mb[ao]_[A-Za-z0-9_-]{8,}|whsec_[A-Za-z0-9_-]{8,}/);
  });
});
