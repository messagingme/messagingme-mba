import { readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// Le disque, observé : une clé de fiche hors du format ne doit jamais y toucher (vigilance 1 du plan du lot 2).
vi.mock('node:fs/promises', async (importOriginal) => {
  const reel = await importOriginal<typeof import('node:fs/promises')>();
  return { ...reel, readFile: vi.fn(reel.readFile), readdir: vi.fn(reel.readdir) };
});

import { readdir, readFile } from 'node:fs/promises';
import { FAQ } from '../src/aide/faq';
import { indexDesFiches } from '../src/aide/fiche-disque';
import { REGLES_WHATSAPP, THEMES_REGLES } from '../src/aide/regles-whatsapp';
import { estLectureDeTiers, raisonDAccord } from '../src/csm/console/fil';
import { ARGS_DE_SEANCE, outilsDeSeanceExposes } from '../src/csm/console/outils';
import { ecrireMessage, jugerLAppel, unPas } from '../src/csm/console/pas';
import { filDe, monter, ouvrir, reponse } from './csm-fixtures';

/**
 * LES SAVOIRS DU CSM DE LA CONSOLE (parité des deux CSM, lot 2, tâche 2.3, plan
 * `docs/superpowers/plans/2026-12-16-parite-des-deux-csm-lot-2.md`) : la FAQ (`lire_faq`), les règles de WhatsApp
 * (`lire_regles`) et les fiches d'aide (`lire_fiche`), lues à la demande, comme Claude Code lit les compétences `faq` et
 * `regles-whatsapp`. Chaque outil passe par le pas, comme le modèle l'appelle : l'index, une entrée, un refus.
 */

/** Ce qu'un outil de séance rend au modèle, appelé par le pas : son résultat, s'il est un refus, et le disque touché. */
async function lire(nom: string, args: unknown): Promise<{ resultat: string; erreur: boolean; disque: number }> {
  const m = monter();
  const qui = await ouvrir(m);
  m.reponses.push(reponse(null, [{ nom, args }]), reponse('Voilà.'));
  await ecrireMessage(m.deps, qui, 'Une question', null);
  await unPas(m.deps, qui);
  // Seul le pas qui exécute l'outil est observé.
  vi.mocked(readFile).mockClear();
  vi.mocked(readdir).mockClear();
  await unPas(m.deps, qui);
  const disque = vi.mocked(readFile).mock.calls.length + vi.mocked(readdir).mock.calls.length;
  const e = (await filDe(m, qui)).find((x) => x.role === 'outil');
  if (e === undefined || e.role !== 'outil') throw new Error('aucun résultat d’outil au fil');
  expect(e.outil).toBe(nom);
  return { resultat: e.resultat ?? '', erreur: e.erreur, disque };
}

describe('🔴 lire_faq : la FAQ de Messaging Me, en français', () => {
  it('sans identifiant : l’index, chaque entrée par son identifiant et sa question, sans ses réponses', async () => {
    const r = await lire('lire_faq', {});
    expect(r.erreur).toBe(false);
    for (const e of FAQ) {
      expect(r.resultat, e.id).toContain(`\`${e.id}\` : ${e.question.fr}`);
      expect(r.resultat, e.id).not.toContain(e.reponse.fr);
    }
  });

  it('une entrée : sa question et sa réponse en français, telles qu’écrites', async () => {
    const e = FAQ.find((x) => x.id === 'numero-britannique')!;
    const r = await lire('lire_faq', { identifiant: 'numero-britannique' });
    expect(r).toMatchObject({ erreur: false, resultat: `${e.question.fr}\n\n${e.reponse.fr}` });
  });

  it('🔴 vigilance 2 : un identifiant inconnu, ou une question posée en clair, est refusé avec l’index, jamais une réponse approchée', async () => {
    const britannique = FAQ.find((x) => x.id === 'numero-britannique')!;
    for (const question of ['numero_britannique', 'Pourquoi un numéro britannique ?']) {
      const r = await lire('lire_faq', { identifiant: question });
      expect(r.erreur, question).toBe(true);
      expect(r.resultat, question).toContain('`numero-britannique` : Pourquoi un numéro britannique ?');
      for (const e of FAQ) expect(r.resultat, `${question} : ${e.id}`).not.toContain(e.reponse.fr);
      expect(r.resultat, question).not.toContain(britannique.reponse.fr.slice(0, 40));
    }
    // Un identifiant vide, l’ancien nom du paramètre, ou une clé de trop : rien n’est lu, et l’index revient aussi.
    for (const args of [{ identifiant: '' }, { question: 'numero-britannique' }, { identifiant: 'numero-britannique', langue: 'fr' }]) {
      const r = await lire('lire_faq', args);
      expect(r.erreur).toBe(true);
      expect(r.resultat).toContain('`numero-britannique`');
    }
  });
});

describe('🔴 lire_regles : les règles de WhatsApp, en français', () => {
  it('sans thème : la liste des thèmes ; avec : le texte français du thème', async () => {
    const index = await lire('lire_regles', {});
    expect(index.erreur).toBe(false);
    for (const t of REGLES_WHATSAPP.themes) expect(index.resultat, t.id).toContain(`\`${t.id}\` : ${t.titre.fr}`);
    const fenetre = REGLES_WHATSAPP.themes.find((t) => t.id === 'fenetre-24-heures')!;
    const r = await lire('lire_regles', { theme: 'fenetre-24-heures' });
    expect(r.erreur).toBe(false);
    expect(r.resultat).toContain(fenetre.texte.fr);
    expect(r.resultat).not.toContain(fenetre.texte.en);
  });

  it('un thème inconnu est refusé, avec la liste des thèmes', async () => {
    const r = await lire('lire_regles', { theme: 'fenetre' });
    expect(r.erreur).toBe(true);
    for (const t of THEMES_REGLES) expect(r.resultat, t).toContain(`\`${t}\``);
  });
});

describe('🔴 lire_fiche : les fiches d’aide, en français, lues sur le disque', () => {
  const FRANCAISES = readdirSync(new URL('../docs/aide/fiches/', import.meta.url), { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.md')).map((e) => e.name.replace(/\.md$/, ''));

  it('l’index : chaque fiche française sous sa clé et son titre, aucune version anglaise', async () => {
    const index = await indexDesFiches();
    expect(index.map((f) => f.cle).sort()).toEqual([...FRANCAISES].sort());
    for (const f of index) expect(f.titre, f.cle).not.toBe('');
    expect(index.find((f) => f.cle === 'inviter-mon-equipe-et-gerer-les-acces')?.titre).toBeTruthy();
    const r = await lire('lire_fiche', {});
    expect(r.erreur).toBe(false);
    for (const f of index) expect(r.resultat, f.cle).toContain(`\`${f.cle}\` : ${f.titre}`);
  });

  it('une fiche : son titre et son texte français, sans son en-tête', async () => {
    const r = await lire('lire_fiche', { cle: 'inviter-mon-equipe-et-gerer-les-acces' });
    expect(r.erreur).toBe(false);
    expect(r.resultat).toMatch(/^# \S/);
    expect(r.resultat).not.toContain('source_empreinte');
    expect(r.resultat).not.toContain('slug:');
  });

  it('une clé bien formée mais inconnue est refusée, avec l’index', async () => {
    const r = await lire('lire_fiche', { cle: 'une-fiche-qui-n-existe-pas' });
    expect(r.erreur).toBe(true);
    expect(r.resultat).toContain('`se-faire-accompagner`');
  });

  it('🔴 vigilance 1 : une clé hors du format est refusée lisiblement, sans aucune lecture du disque', async () => {
    for (const cle of ['../aide', 'Fiche', 'x'.repeat(200), 'en/se-faire-accompagner', '..']) {
      const r = await lire('lire_fiche', { cle });
      expect(r.disque, `${cle} : le disque a été lu`).toBe(0);
      expect(r.erreur, cle).toBe(true);
      expect(r.resultat, cle).toContain('lire_fiche');
    }
    // Le contrôle voit une lecture : une fiche connue, elle, se lit bien sur le disque.
    expect((await lire('lire_fiche', { cle: 'se-faire-accompagner' })).disque).toBeGreaterThan(0);
  });

  it('🔴 un disque illisible : un refus lisible, journalisé avec l’espace et la séance, et l’échec n’est pas gardé', async () => {
    // Des modules neufs, dont l'index n'a encore rien gardé (les cas précédents l'ont lu sur le disque).
    vi.resetModules();
    const disque = await import('node:fs/promises');
    const pas = await import('../src/csm/console/pas');
    vi.mocked(disque.readdir).mockRejectedValueOnce(Object.assign(new Error('disque illisible'), { code: 'EIO' }));
    const m = monter();
    const journal: Array<{ message: string; detail: Record<string, unknown> }> = [];
    m.deps.journaliser = (message, detail) => { journal.push({ message, detail }); };
    const qui = await ouvrir(m);
    m.reponses.push(reponse(null, [{ nom: 'lire_fiche', args: {} }]), reponse(null, [{ nom: 'lire_fiche', args: {} }]), reponse('Voilà.'));
    await pas.ecrireMessage(m.deps, qui, 'Une fiche', null);
    for (let i = 0; i < 6; i++) await pas.unPas(m.deps, qui);
    const sorties = (await filDe(m, qui)).flatMap((e) => (e.role === 'outil' ? [e] : []));
    expect(sorties[0]).toMatchObject({ outil: 'lire_fiche', erreur: true, resultat: 'Les fiches d’aide n’ont pas pu être lues : continuez sans elles.' });
    expect(journal).toContainEqual({
      message: 'csm_fiche_illisible', detail: expect.objectContaining({ tenantId: qui.tenantId, seanceId: qui.seanceId, cle: null }),
    });
    // La lecture suivante, le disque revenu, rend l'index : l'échec n'a pas été gardé pour la vie du processus.
    expect(sorties[1]).toMatchObject({ outil: 'lire_fiche', erreur: false });
    expect(sorties[1]!.resultat).toContain('`se-faire-accompagner` : Se faire accompagner dans la console');
    // Le graphe du pas se recharge entier (`resetModules`) : plusieurs secondes sous la charge de la suite complète.
  }, 60_000);
});

describe('🔴 trois lectures de nos propres textes', () => {
  const NOMS = ['lire_faq', 'lire_regles', 'lire_fiche'] as const;

  it('leurs schémas annoncent leurs bornes : les identifiants de la FAQ, les thèmes, la forme d’une clé de fiche', () => {
    const schema = (nom: string) => outilsDeSeanceExposes().find((o) => o.name === nom)!.parameters as {
      properties: Record<string, { maxLength?: number; minLength?: number; pattern?: string; enum?: string[] }>; required?: string[];
    };
    expect(schema('lire_faq').properties.identifiant!.enum).toEqual(FAQ.map((e) => e.id));
    expect(schema('lire_regles').properties.theme!.enum).toEqual([...THEMES_REGLES]);
    expect(schema('lire_fiche').properties.cle).toMatchObject({ maxLength: 120 });
    expect(schema('lire_fiche').properties.cle!.pattern).toBeTruthy();
    for (const nom of NOMS) expect(schema(nom).required ?? [], nom).toEqual([]);
    expect(ARGS_DE_SEANCE.lire_fiche.safeParse({ cle: 'Fiche' }).success).toBe(false);
    expect(ARGS_DE_SEANCE.lire_fiche.safeParse({ cle: 'se-faire-accompagner' }).success).toBe(true);
  });

  it('aucune n’est une lecture de tiers ni n’attend l’accord, et le suivi sans personne les laisse passer', () => {
    const suivi = { mode: 'suivi' as const, ecritures: new Set<string>() };
    const catalogue = new Set<string>();
    for (const nom of NOMS) {
      expect(estLectureDeTiers(nom), nom).toBe(false);
      expect(raisonDAccord(nom, []), nom).toBeNull();
      expect(jugerLAppel({ id: 'a', outil: nom, arguments: '{}' }, suivi, catalogue), nom).toMatchObject({ refus: null, nom });
      expect(jugerLAppel({ id: 'a', outil: nom, arguments: '{}' }, { mode: 'console' }, catalogue), nom).toMatchObject({ refus: null, nom });
    }
  });
});
