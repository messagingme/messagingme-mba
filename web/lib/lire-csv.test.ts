import { describe, it, expect } from 'vitest';
import { lireTexteCsv } from './lire-csv';

/** « Prénom;Ville » puis « Zoé;Saïd » : les octets tels qu'Excel les écrit, selon l'enregistrement choisi. */
const TEXTE = 'Prénom;Ville\nZoé;Saïd';
const fichier = (octets: number[] | Uint8Array) => new Blob([new Uint8Array(octets)]);

describe('🔴 un CSV déposé garde ses accents, quel que soit son encodage (vécu le 2026-12-10)', () => {
  it('un CSV en UTF-8 se lit tel quel', async () => {
    expect(await lireTexteCsv(fichier(new TextEncoder().encode(TEXTE)))).toBe(TEXTE);
  });

  it('le « CSV UTF-8 » d’Excel : la marque d’ordre (BOM) disparaît, l’en-tête reste « Prénom »', async () => {
    expect(await lireTexteCsv(fichier([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(TEXTE)]))).toBe(TEXTE);
  });

  it('le CSV d’Excel sous Windows (Windows-1252) : « é » et « ï » arrivent, jamais un « � »', async () => {
    const octets = [...TEXTE].map((c) => ({ é: 0xe9, ï: 0xef } as Record<string, number>)[c] ?? c.charCodeAt(0));
    const lu = await lireTexteCsv(fichier(octets));
    expect(lu).toBe(TEXTE);
    expect(lu).not.toContain('�');
  });
});
