import { describe, expect, it } from 'vitest';
import { LONGUEUR_MAX_NOM_IA, nomDIa } from '../web/lib/partage/nom-ia';

/**
 * Le nom de l'IA que la page du lien affiche (plan `2026-12-25-tunnel-numero-tous-assistants.md`, « Le bon nom ») : déclaré
 * par l'IA, donc non vérifié. Ce qui n'est pas un simple nom rend `null`, et la page dit « votre IA ».
 */
describe('nomDIa : le nom d’une IA, ou rien', () => {
  it('garde un vrai nom, dans toute écriture', () => {
    for (const nom of ['Muse', 'Hermes Agent', 'ChatGPT', 'Claude Code', 'Codex', 'AI 同事平台', 'Muse for Jesr AI', 'Navōn', 'GPT-4o', 'Le Chat', 'L’assistant d’Éloïse', 'R&D Bot', 'Agent 2026']) {
      expect(nomDIa(nom), nom).toBe(nom);
    }
  });

  it('ramène les espaces de trop, sans rien changer d’autre', () => {
    expect(nomDIa('  Hermes   Agent ')).toBe('Hermes Agent');
  });

  it('quarante caractères passent, quarante et un non', () => {
    expect(nomDIa('a'.repeat(LONGUEUR_MAX_NOM_IA))).toBe('a'.repeat(LONGUEUR_MAX_NOM_IA));
    expect(nomDIa('a'.repeat(LONGUEUR_MAX_NOM_IA + 1))).toBeNull();
    // Compté en caractères, pas en unités UTF-16 : quarante idéogrammes hors du plan de base font quatre-vingts unités.
    expect(nomDIa('𠀀'.repeat(LONGUEUR_MAX_NOM_IA))).toBe('𠀀'.repeat(LONGUEUR_MAX_NOM_IA));
  });

  it('refuse ce qui n’est pas un nom : rien, un autre type, une ponctuation seule', () => {
    for (const brut of [undefined, null, 42, {}, '', '   ', '...', '-', '2026']) expect(nomDIa(brut), String(brut)).toBeNull();
  });

  it('🔴 refuse un nom piégé : une adresse, un numéro, une balise, une consigne', () => {
    for (const piege of [
      'evil.com', 'Cliquez sur evil.com', 'https://evil.test', 'www.evil.test', 'aide@evil.test', 'Make.com',
      'Appelez le 0612345678', '+33 6 12 34 56 78', 'Agent 12345',
      '<script>alert(1)</script>', 'Muse <b>', 'Muse\u202Eesu', 'Muse\u0000', 'Muse 🤖', 'a/b', 'a:b', 'a_b', 'Muse (officiel)', 'Muse !', 'Muse, urgent',
    ]) expect(nomDIa(piege), piege).toBeNull();
  });

  it('🔴 refuse notre nom, seul ou dans un autre', () => {
    for (const nom of ['Messaging Me', 'messagingme', 'MESSAGING-ME', 'Messaging Me Assistance', 'Support Messaging.Me']) expect(nomDIa(nom), nom).toBeNull();
  });
});
