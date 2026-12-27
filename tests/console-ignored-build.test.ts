import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * La console ne se reconstruit sur Vercel que si `web/` a changé (Build CPU Minutes). Sa commande doit rester celle de
 * la vitrine : jamais d'issue en erreur (clone de profondeur 10, sans remote), et toute issue autre qu'un diff vide
 * construit.
 */
describe('Ignored Build Step de la console', () => {
  const lire = (p: string) => JSON.parse(readFileSync(p, 'utf8')).ignoreCommand as string;

  it('existe et reprend mot pour mot celle de la vitrine', () => {
    expect(lire('web/vercel.json')).toBe(lire('site/vercel.json'));
  });

  it('ne compare que le dossier de la console et retombe sur un build', () => {
    const cmd = lire('web/vercel.json');
    expect(cmd).toContain('git diff --quiet "$P" HEAD -- . || exit 1');
    expect(cmd).toContain('https://github.com/messagingme/messagingme-mba');
  });

  it('Vercel refuse au-delà de 256 caractères', () => {
    expect(lire('web/vercel.json').length).toBeLessThanOrEqual(256);
  });

  // Une variable `NEXT_PUBLIC_*` posée puis « Redeploy » : même commit, diff vide, et la valeur n'arrivait jamais (2026-12-27).
  it.skipIf(spawnSync('sh', ['-c', 'true']).status !== 0)('🔴 redéployer le MÊME commit construit, un commit qui ne touche pas le dossier non', () => {
    const depot = mkdtempSync(join(tmpdir(), 'ignored-build-'));
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=', ...a], { cwd: depot, encoding: 'utf8' }).trim();
    const poser = (fichier: string, texte: string) => { writeFileSync(join(depot, fichier), texte); git('add', '.'); git('commit', '-qm', fichier); return git('rev-parse', 'HEAD'); };
    const issue = (avant: string) => spawnSync('sh', ['-c', lire('web/vercel.json')], { cwd: join(depot, 'web'), env: { ...process.env, VERCEL_GIT_PREVIOUS_SHA: avant } }).status;
    try {
      git('init', '-q');
      mkdirSync(join(depot, 'web'));
      const console1 = poser('web/a.txt', '1');
      const ailleurs = poser('b.txt', '1');
      expect(issue(console1)).toBe(0); // rien de neuf dans web/ : on saute
      expect(issue(ailleurs)).toBe(1); // le même commit : on construit
      expect(issue('')).toBe(1);
      poser('web/a.txt', '2');
      expect(issue(ailleurs)).toBe(1); // web/ a changé
    } finally {
      rmSync(depot, { recursive: true, force: true });
    }
  });
});
