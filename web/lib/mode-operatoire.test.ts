import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { casDuModeOperatoire, MODE_OPERATOIRE, morceauxDeConsigne, NOM_DU_CAS, type CasModeOperatoire } from './partage/mode-operatoire';

// Hors de `lib/partage/`, qui n'importe que lui-même (`tests/partage.test.ts`).
const PUBLIC = join(__dirname, '..', 'public', 'mode-operatoire');
const CAS = Object.keys(MODE_OPERATOIRE) as CasModeOperatoire[];

describe('le mode opératoire de la fenêtre de Meta', () => {
  it('chaque cas a ses écrans, nommés, chacun avec un titre et une consigne dans les deux langues', () => {
    for (const cas of CAS) {
      const ecrans = MODE_OPERATOIRE[cas];
      expect(ecrans.length, cas).toBeGreaterThanOrEqual(5);
      expect(NOM_DU_CAS[cas].fr && NOM_DU_CAS[cas].en, cas).toBeTruthy();
      expect(new Set(ecrans.map((e) => e.cle)).size, `${cas} : clés en double`).toBe(ecrans.length);
      for (const e of ecrans) {
        for (const l of ['fr', 'en'] as const) {
          expect(e.titre[l].length, `${cas}/${e.cle}`).toBeGreaterThan(0);
          expect(e.consigne[l].length, `${cas}/${e.cle}`).toBeGreaterThan(0);
          // Le geste en gras : des `**` par paires, sinon le reste de la consigne passerait en gras.
          expect(e.consigne[l].split('**').length % 2, `${cas}/${e.cle} ${l} : ** impair`).toBe(1);
          expect(e.consigne[l], `${cas}/${e.cle} ${l}`).not.toMatch(/[\u2013\u2014]/);
        }
      }
    }
  });

  it('🔴 chaque capture citée existe, et chaque repère tient dans l’image', () => {
    for (const cas of CAS) {
      for (const e of MODE_OPERATOIRE[cas]) {
        if (e.capture) expect(existsSync(join(PUBLIC, `${e.capture}.webp`)), `${cas}/${e.cle} : ${e.capture}.webp`).toBe(true);
        for (const r of e.reperes ?? []) {
          expect(e.capture, `${cas}/${e.cle} : un repère sans capture`).toBeDefined();
          expect(r.x >= 0 && r.y >= 0 && r.l > 0 && r.h > 0 && r.x + r.l <= 100 && r.y + r.h <= 100, `${cas}/${e.cle}`).toBe(true);
        }
      }
    }
  });

  it('🔴 le code en direct sur le seul numéro fourni ; « Appel téléphonique » y est exigé, jamais le SMS', () => {
    expect(CAS.filter((c) => MODE_OPERATOIRE[c].some((e) => e.code))).toEqual(['fourni']);
    const numero = MODE_OPERATOIRE.fourni.find((e) => e.cle === 'numero')!;
    expect(numero.consigne.fr).toContain('**« Appel téléphonique »**');
    expect(numero.consigne.en).toContain('**“Phone call”**');
    // L'application gardée relie le téléphone par le code QR.
    expect(MODE_OPERATOIRE.coexistence.map((e) => e.cle)).toContain('qr');
  });

  it('le cas du panneau suit l’issue ouverte ; la ligne de crédit n’en a pas', () => {
    expect(casDuModeOperatoire('fourni', false)).toBe('fourni');
    expect(casDuModeOperatoire('apporte', false)).toBe('apporte');
    expect(casDuModeOperatoire('coexistence', false)).toBe('coexistence');
    expect(casDuModeOperatoire('fourni_application', false)).toBe('coexistence');
    expect(casDuModeOperatoire('fourni', true)).toBeNull();
    expect(casDuModeOperatoire(null, false)).toBeNull();
  });

  it('une consigne se découpe en morceaux, le geste en gras', () => {
    expect(morceauxDeConsigne('Cochez **« Appel »**, puis « Suivant ».')).toEqual([
      { texte: 'Cochez ', gras: false }, { texte: '« Appel »', gras: true }, { texte: ', puis « Suivant ».', gras: false },
    ]);
  });
});
