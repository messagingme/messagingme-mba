import { describe, it, expect } from 'vitest';
import { causeDeCoupure } from '../src/meta/raison-coupure';
import { modeleDe } from '../src/emails-produit/catalogue';
import { rendre, valeursExemple } from '../src/emails-produit/rendu';

describe('pourquoi Meta a coupé la liaison', () => {
  it('🔴 chaque raison a sa phrase ; inconnue ou absente, les cas courants, sans affirmer', () => {
    expect(causeDeCoupure('BUSINESS_DOWNGRADE').fr).toMatch(/WhatsApp ordinaire/);
    expect(causeDeCoupure('PRIMARY_INACTIVITY').fr).toMatch(/deux semaines/);
    for (const r of [null, undefined, 'RAISON_NEUVE']) expect(causeDeCoupure(r).fr).toMatch(/par exemple/);
  });

  it('🔴 l’e-mail dit la cause de CETTE coupure, dans la langue de la personne', () => {
    const m = modeleDe('coexistence_coupee')!;
    const v = { ...valeursExemple(m), cause: 'BUSINESS_DOWNGRADE' };
    const fr = JSON.stringify(rendre(m, m.textes.fr, v, 'fr'));
    const en = JSON.stringify(rendre(m, m.textes.en, v, 'en'));
    expect(fr).toMatch(/WhatsApp ordinaire/); expect(fr).not.toMatch(/deux semaines|regular WhatsApp/);
    expect(en).toMatch(/regular WhatsApp app/); expect(en).not.toMatch(/two weeks/);
    expect(JSON.stringify(rendre(m, m.textes.fr, { ...v, cause: 'INCONNUE' }, 'fr'))).toMatch(/par exemple/);
  });
});
