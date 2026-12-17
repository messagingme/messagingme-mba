import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { REGLES_WHATSAPP, THEMES_REGLES, reglesPourLaConsole, skillReglesWhatsapp } from '../src/aide/regles-whatsapp';
import { FAQ } from '../src/aide/faq';

/**
 * LES RÈGLES DE WHATSAPP ONT UNE SEULE SOURCE (parité des deux CSM, lot 2) : `src/aide/regles-whatsapp.ts`. La compétence
 * `regles-whatsapp` du plugin s'en génère, en anglais, au caractère près (`npm run plugin:generer`) ; le CSM de la console
 * en lit le français, thème par thème (`lire_regles`). Les deux langues disent la même chose : mêmes thèmes, même ordre,
 * mêmes outils et mêmes codes cités, et pas une phrase anglaise laissée dans le français.
 */
const SKILL = resolve(__dirname, '..', 'plugin', 'skills', 'regles-whatsapp', 'SKILL.md');

/** Les outils et les codes qu'un texte cite en code (`list_templates`, `quota_exceeded`, `prix_meta`), dans l'ordre. */
const codesCites = (texte: string): string[] =>
  [...texte.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map((m) => m[1]!);

/** Le texte sans ce qui reste en anglais exprès : le code, les citations « … » (des libellés de Meta) et les adresses. */
const prose = (texte: string): string => texte.replace(/`[^`]*`/g, ' ').replace(/«[^»]*»/g, ' ').replace(/https?:\/\/\S+/g, ' ');

/** Des mots qu'une phrase anglaise porte presque toujours, et qu'aucune phrase française n'emploie. */
const ANGLAIS = /(?<!\p{L})(?:the|and|with|your|you|is|are|only|within|after|their|they|which|when|will|must|this|that|not|can|of|to|for|by|its|template|templates)(?!\p{L})/iu;

describe('la compétence du plugin', () => {
  it('🔴 se génère depuis la source, égale au caractère près au fichier publié (npm run plugin:generer)', () => {
    expect(skillReglesWhatsapp()).toBe(readFileSync(SKILL, 'utf8'));
  });
});

describe('les thèmes, en deux langues', () => {
  it('six, dans l’ordre de la compétence, chacun avec son titre et son texte dans les deux langues, non vides', () => {
    expect(REGLES_WHATSAPP.themes.map((t) => t.id)).toEqual([
      'fenetre-24-heures', 'modeles', 'consentement-stop', 'qualite-et-limites', 'medias-recus', 'argent',
    ]);
    expect(REGLES_WHATSAPP.themes.map((t) => t.id)).toEqual([...THEMES_REGLES]);
    for (const t of REGLES_WHATSAPP.themes) {
      for (const texte of [t.titre.fr, t.titre.en, t.texte.fr, t.texte.en]) expect(texte.trim(), t.id).not.toBe('');
      expect(t.texte.fr, t.id).not.toBe(t.texte.en);
    }
    for (const texte of [REGLES_WHATSAPP.introduction.fr, REGLES_WHATSAPP.introduction.en, REGLES_WHATSAPP.description]) {
      expect(texte.trim()).not.toBe('');
    }
  });

  it('🔴 parité : chaque thème cite les mêmes outils et les mêmes codes, dans le même ordre, en français et en anglais', () => {
    for (const t of REGLES_WHATSAPP.themes) expect(codesCites(t.texte.fr), t.id).toEqual(codesCites(t.texte.en));
    // Le contrôle voit un outil oublié : il n'est pas vide sur les thèmes qui en citent.
    expect(codesCites(REGLES_WHATSAPP.themes.find((t) => t.id === 'argent')!.texte.en)).toContain('prix_meta');
  });

  it('🔴 le français ne garde aucune phrase anglaise, dit « modèle » et non « template », et n’a ni tiret long ni tutoiement', () => {
    const francais = [REGLES_WHATSAPP.introduction.fr, ...REGLES_WHATSAPP.themes.flatMap((t) => [t.titre.fr, t.texte.fr])];
    for (const texte of francais) {
      const reste = prose(texte).split(/(?<=[.:;])\s+/).filter((phrase) => ANGLAIS.test(phrase));
      expect(reste, texte.slice(0, 60)).toEqual([]);
      expect(texte).not.toMatch(/[—–]/);
      // La règle du banc (`TUTOIEMENT`, `src/csm/banc.ts`) : « ton » et « ta » y manquent exprès, « son ton » est un nom.
      expect(texte).not.toMatch(/(^|[^\p{L}])(tu|toi|t['’](as|es|en|y))(?![\p{L}])/iu);
    }
    // Le contrôle voit une phrase anglaise restée là.
    expect(ANGLAIS.test(prose('Une règle. The window is the person’s, not yours.'))).toBe(true);
  });

  it('🔴 chaque entrée de la FAQ que les règles citent existe : le CSM de la console la lit par son identifiant', () => {
    const citees = REGLES_WHATSAPP.themes.flatMap((t) => [...t.texte.fr.matchAll(/la FAQ \(([a-z0-9-]+)\)/g)].map((m) => m[1]!));
    // Le contrôle n'est pas vide : la règle de l'argent renvoie à l'entrée sur ce que Meta facture.
    expect(citees).toContain('ce-que-meta-facture');
    const ids = new Set(FAQ.map((e) => e.id));
    expect(citees.filter((id) => !ids.has(id))).toEqual([]);
  });

  it('🔴 aucun prix de Meta chiffré, dans aucune langue : le prix se lit dans l’outil', () => {
    for (const t of REGLES_WHATSAPP.themes) {
      for (const texte of [t.texte.fr, t.texte.en]) expect(texte, t.id).not.toMatch(/\b0[,.]\d|\bcts?\b|centimes?|\bcents?\b|\$\s*\d|\d\s*\$/);
    }
  });
});

describe('ce que lit le CSM de la console (lire_regles)', () => {
  it('sans thème : l’introduction, puis chaque thème sous son identifiant et son titre français', () => {
    const index = reglesPourLaConsole();
    expect(index).toContain(REGLES_WHATSAPP.introduction.fr);
    for (const t of REGLES_WHATSAPP.themes) {
      expect(index, t.id).toContain(`\`${t.id}\` : ${t.titre.fr}`);
      expect(index, t.id).not.toContain(t.texte.fr);
    }
  });

  it('un thème : son titre et son texte en français, jamais l’anglais', () => {
    const fenetre = REGLES_WHATSAPP.themes.find((t) => t.id === 'fenetre-24-heures')!;
    const lu = reglesPourLaConsole('fenetre-24-heures');
    expect(lu).toContain(fenetre.titre.fr);
    expect(lu).toContain(fenetre.texte.fr);
    expect(lu).toContain('24 heures');
    expect(lu).not.toContain(fenetre.texte.en);
    for (const t of REGLES_WHATSAPP.themes) expect(reglesPourLaConsole(t.id), t.id).toContain(t.texte.fr);
  });
});
