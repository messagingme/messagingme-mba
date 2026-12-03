import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { RELANCE_131049, heureDansLeFuseau, matinDansLeFuseau } from '../src/campaign/retry-sweep';
import { RELANCE_LIMITE_META, descriptionDuReessai } from '../web/lib/campagne-chaine';
import { ERREURS_META } from '../web/lib/erreurs-meta';

/**
 * LA RELANCE D'UN ENVOI BLOQUÉ PAR UNE LIMITE DE META (131049), LIVRAISON 9e DE B10.
 *
 * Elle n'avait jamais lieu en production (mesuré le 2026-12-03) : le worker lisait l'heure de Paris par
 * `Intl.DateTimeFormat('fr-FR', …).format`, qui rend « 10 h », et `Number('10 h')` vaut `NaN` ; la fenêtre du matin
 * n'était jamais vraie, et chaque test du balayage l'injectait vraie. D'où trois choses ici, sur la VRAIE implémentation :
 * l'heure lue en nombre et la fenêtre, dans le fuseau de l'espace (minuit, 8 h, 11 h 59, midi, les deux changements
 * d'heure, un fuseau d'outre-mer), le câblage du worker qui ne fait plus que l'appeler, et les textes de `web/` qui
 * recopient les nombres du balayage (la console ne peut pas importer `src/`). La borne d'âge et la garde du statut de la
 * campagne ont leur banc : `tests/integration/relance-131049.integration.test.ts`.
 */

/** Un instant en UTC, écrit à la minute. */
const utc = (iso: string): Date => new Date(`${iso}:00Z`);
const PARIS = 'Europe/Paris';
/** Un fuseau d'outre-mer sans heure d'été (UTC-4) : la relecture de la 9e. */
const MARTINIQUE = 'America/Martinique';

describe('l’heure de l’espace, lue en nombre, et la fenêtre du matin (livraison 9e de B10)', () => {
  it('🔴 minuit vaut 0, jamais 24 ni NaN, en hiver comme en été ; la fenêtre est fermée', () => {
    for (const minuit of [utc('2026-12-02T23:00'), utc('2026-06-30T22:00')]) {
      expect(heureDansLeFuseau(minuit, PARIS), minuit.toISOString()).toBe(0);
      expect(matinDansLeFuseau(minuit, PARIS), minuit.toISOString()).toBe(false);
    }
  });

  it('🔴 la fenêtre s’ouvre à 8 h, reste ouverte à 11 h 59, se ferme à midi (Paris, heure d’hiver, UTC+1)', () => {
    const cas: Array<[string, number, boolean]> = [
      ['2026-12-03T06:59', 7, false],
      ['2026-12-03T07:00', 8, true],
      ['2026-12-03T10:59', 11, true],
      ['2026-12-03T11:00', 12, false],
    ];
    for (const [iso, heure, matin] of cas) {
      expect(heureDansLeFuseau(utc(iso), PARIS), iso).toBe(heure);
      expect(matinDansLeFuseau(utc(iso), PARIS), iso).toBe(matin);
    }
  });

  it('🔴 et en heure d’été (UTC+2) : les mêmes heures de Paris, deux heures avant en UTC', () => {
    const cas: Array<[string, number, boolean]> = [
      ['2026-07-01T05:59', 7, false],
      ['2026-07-01T06:00', 8, true],
      ['2026-07-01T09:59', 11, true],
      ['2026-07-01T10:00', 12, false],
    ];
    for (const [iso, heure, matin] of cas) {
      expect(heureDansLeFuseau(utc(iso), PARIS), iso).toBe(heure);
      expect(matinDansLeFuseau(utc(iso), PARIS), iso).toBe(matin);
    }
  });

  it('🔴 le passage à l’heure d’été (29 mars 2026) : 2 h n’existe pas, et la fenêtre suit l’heure de Paris, pas un décalage fixe', () => {
    // La journée de Paris, de minuit (23 h UTC la veille) à 23 h : vingt-trois heures, sans 2 h.
    const heures = Array.from({ length: 23 }, (_, i) => heureDansLeFuseau(new Date(Date.UTC(2026, 2, 28, 23 + i)), PARIS));
    expect(heures).toEqual([0, 1, ...Array.from({ length: 21 }, (_, i) => i + 3)]);
    // La veille, en heure d'hiver : 8 h à Paris, c'est 7 h UTC.
    expect([matinDansLeFuseau(utc('2026-03-28T06:59'), PARIS), matinDansLeFuseau(utc('2026-03-28T07:00'), PARIS)]).toEqual([false, true]);
    // Le jour même, en heure d'été : 8 h à Paris, c'est 6 h UTC ; midi, 10 h UTC.
    expect([matinDansLeFuseau(utc('2026-03-29T05:59'), PARIS), matinDansLeFuseau(utc('2026-03-29T06:00'), PARIS)]).toEqual([false, true]);
    expect([matinDansLeFuseau(utc('2026-03-29T09:59'), PARIS), matinDansLeFuseau(utc('2026-03-29T10:00'), PARIS)]).toEqual([true, false]);
  });

  it('🔴 le passage à l’heure d’hiver (25 octobre 2026) : 2 h revient deux fois, et la fenêtre suit l’heure de Paris', () => {
    // La journée de Paris, de minuit (22 h UTC la veille) à 23 h : vingt-cinq heures, 2 h deux fois.
    const heures = Array.from({ length: 25 }, (_, i) => heureDansLeFuseau(new Date(Date.UTC(2026, 9, 24, 22 + i)), PARIS));
    expect(heures).toEqual([0, 1, 2, 2, ...Array.from({ length: 21 }, (_, i) => i + 3)]);
    // La veille, en heure d'été : 8 h à Paris, c'est 6 h UTC.
    expect([matinDansLeFuseau(utc('2026-10-24T05:59'), PARIS), matinDansLeFuseau(utc('2026-10-24T06:00'), PARIS)]).toEqual([false, true]);
    // Le jour même, en heure d'hiver : 8 h à Paris, c'est 7 h UTC ; midi, 11 h UTC.
    expect([matinDansLeFuseau(utc('2026-10-25T06:59'), PARIS), matinDansLeFuseau(utc('2026-10-25T07:00'), PARIS)]).toEqual([false, true]);
    expect([matinDansLeFuseau(utc('2026-10-25T10:59'), PARIS), matinDansLeFuseau(utc('2026-10-25T11:00'), PARIS)]).toEqual([true, false]);
  });

  it('🔴 le matin d’un espace en Martinique est le sien : à 10 h de Paris il y est 5 h, la fenêtre s’ouvre à 12 h UTC', () => {
    const cas: Array<[string, number, boolean]> = [
      ['2026-12-03T09:00', 5, false],
      ['2026-12-03T11:59', 7, false],
      ['2026-12-03T12:00', 8, true],
      ['2026-12-03T15:59', 11, true],
      ['2026-12-03T16:00', 12, false],
    ];
    for (const [iso, heure, matin] of cas) {
      expect(heureDansLeFuseau(utc(iso), MARTINIQUE), iso).toBe(heure);
      expect(matinDansLeFuseau(utc(iso), MARTINIQUE), iso).toBe(matin);
    }
    // Le même instant, deux espaces : le matin de l'un est la nuit de l'autre.
    expect([matinDansLeFuseau(utc('2026-12-03T09:00'), PARIS), matinDansLeFuseau(utc('2026-12-03T09:00'), MARTINIQUE)]).toEqual([true, false]);
  });

  it('un fuseau inconnu lève : la fenêtre échoue fermé chez l’appelant, qui saute le destinataire', () => {
    expect(() => matinDansLeFuseau(utc('2026-12-03T09:00'), 'Mars/Olympus')).toThrow(RangeError);
  });

  it('chaque heure d’une année est un entier de 0 à 23, et la fenêtre dure quatre heures chaque jour', () => {
    const jourDeParis = new Intl.DateTimeFormat('en-CA', { timeZone: PARIS });
    const matins = new Map<string, number>();
    for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += 3_600_000) {
      const h = heureDansLeFuseau(new Date(t), PARIS);
      if (!(Number.isInteger(h) && h >= 0 && h <= 23)) expect.fail(`${new Date(t).toISOString()} : ${h}`);
      if (matinDansLeFuseau(new Date(t), PARIS)) {
        const jour = jourDeParis.format(new Date(t));
        matins.set(jour, (matins.get(jour) ?? 0) + 1);
      }
    }
    expect(matins.size).toBe(365);
    expect(new Set(matins.values())).toEqual(new Set([RELANCE_131049.matinFin - RELANCE_131049.matinDebut]));
  });
});

describe('le câblage du worker ne fait plus qu’appeler la fenêtre, dans le fuseau de l’espace (livraison 9e de B10)', () => {
  const source = readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8');
  /** Sans les commentaires : une explication qui CITE le bon code ne doit pas faire passer un câblage fautif. */
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  it('🔴 la fenêtre du matin est la fonction testée ici, à l’instant du balayage, dans le fuseau que lisent ses heures d’ouverture', () => {
    expect(code).toMatch(/isMorningWindow: async \(tenant: string\) => matinDansLeFuseau\(new Date\(\), \(await settingsStore\.horairesEffectifs\(tenant\)\)\.timezone\),/);
    expect(code).toMatch(/list131049: \(\) => repo\.listRetry131049\(Date\.now\(\)\),/);
    // Plus aucune lecture d'heure à la main pour ce balayage : celle d'avant rendait NaN.
    expect(code).not.toMatch(/isMorningParis|matinAParis/);
    const bloc = code.slice(code.indexOf('const flagUnreachable'), code.indexOf("taches.programmer('auto-relance-echecs'"));
    expect(bloc).toMatch(/runRetrySweep\(/);
    expect(bloc).not.toMatch(/Intl\.|toLocale|getHours|Europe\/Paris/);
  });
});

describe('les textes de la console recopient les nombres du balayage (livraison 9e de B10)', () => {
  // Lus dans chaque test, jamais au montage du bloc : sur le code d'avant (sans la constante), chaque test est rouge à son
  // tour au lieu d'un fichier qui ne se charge pas.
  const nombres = (): typeof RELANCE_131049 => RELANCE_131049;

  it('🔴 la console recopie les nombres du balayage', () => {
    expect(nombres()).toEqual({ matinDebut: 8, matinFin: 12, delaiMinHeures: 24, ageMaxHeures: 72 });
    expect(RELANCE_LIMITE_META).toEqual(nombres());
  });

  it('🔴 la case « Réessayer les envois qui échouent » dit la remise en attente le matin de l’espace, le délai, la borne et le débit', () => {
    const { matinDebut, matinFin, delaiMinHeures, ageMaxHeures } = nombres();
    const texte = descriptionDuReessai({ heuresOuvrees: false, scenario: false });
    expect(texte).toBe(`Un envoi bloqué par une limite de Meta est remis en attente une fois, un matin entre ${matinDebut} h et ${matinFin} h `
      + `(heure de votre espace), au moins ${delaiMinHeures} heures et au plus ${ageMaxHeures} heures après son échec, puis repart `
      + 'au débit de la campagne ; un numéro non délivrable est retenté une fois, puis marqué injoignable. Sans chaîne de repli, '
      + 'c’est le seul rattrapage disponible ; un message d’un scénario, lui, n’est pas réessayé.');
    expect(texte).not.toMatch(/lendemain|Paris/);
  });

  it('🔴 heures ouvrées cochées sur la même étape : la case dit que les deux réessais attendent l’ouverture', () => {
    const texte = descriptionDuReessai({ heuresOuvrees: true, scenario: false });
    expect(texte).toContain('un matin entre 8 h et 12 h (heure de votre espace), pendant vos heures d’ouverture, au moins');
    expect(texte).toContain('un numéro non délivrable est retenté une fois, pendant vos heures d’ouverture, puis marqué injoignable');
  });

  it('🔴 une campagne qui ouvre un scénario : la case ne promet aucun réessai, ses messages n’en ont pas', () => {
    for (const heuresOuvrees of [false, true]) {
      const texte = descriptionDuReessai({ heuresOuvrees, scenario: true });
      expect(texte).toBe('Votre campagne ouvre un scénario : un message du scénario que Meta n’arrive pas à livrer n’est pas réessayé, '
        + 'son échec arrive au fil de la conversation, pas à la campagne.');
    }
  });

  it('🔴 la case lit la case voisine des heures ouvrées et le contenu du premier étage', () => {
    const source = readFileSync(new URL('../web/components/campagne/EtapeCanal.tsx', import.meta.url), 'utf8');
    expect(source).toMatch(/description=\{descriptionDuReessai\(\{\s*heuresOuvrees: etat\.heuresOuvrees,\s*scenario: etat\.contenus\[RANG_INITIAL\]\?\.formule === 'avec_scenario',\s*\}\)\}/);
  });

  it('🔴 le catalogue des erreurs, en français et en anglais, dit la même chose du 131049', () => {
    const { matinDebut, matinFin, delaiMinHeures, ageMaxHeures } = nombres();
    const e = ERREURS_META.find((x) => x.code === 131049);
    const [fr, en] = e && 'chezNous' in e ? e.chezNous : ['', ''];
    expect(fr).toContain(`il est remis en attente une fois, un matin entre ${matinDebut} h et ${matinFin} h (heure de l’espace, et pendant ses heures `
      + `d’ouverture si la campagne les attend), au moins ${delaiMinHeures} heures et au plus ${ageMaxHeures} heures après son échec, puis repart au débit de la campagne.`);
    expect(en).toContain(`it is queued again once, in the morning (${matinDebut}:00 to ${matinFin}:00 in the workspace’s time zone, and within its opening `
      + `hours if the campaign waits for them), at least ${delaiMinHeures} and at most ${ageMaxHeures} hours after it failed, then leaves at the campaign’s rate.`);
    expect(`${fr} ${en}`).not.toMatch(/lendemain|next morning|Paris/);
  });
});
