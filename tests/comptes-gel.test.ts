import { describe, it, expect, vi } from 'vitest';
import { creerGelNumeros } from '../src/comptes/gel';
import { DROITS, type Offre } from '../src/offres/offres';
import type { OffreEspace } from '../src/offres/offre.pg';

/**
 * 🔴 LES NUMÉROS EN TROP D'UN COMPTE (spec `2026-12-29-plusieurs-numeros-design.md`, décision de Julien : gelés, les plus
 * anciens gardés). Le principal a le rang 0, les espaces ajoutés 1, 2, 3 dans l'ordre de leur ajout ; une formule qui
 * couvre N numéros sert les rangs 0 à N-1. Rien n'est écrit : le gel se calcule, et se lève seul quand la formule revient.
 */
const AJOUTE = { principalId: 'principal', ajoute: true };
const SEUL = { principalId: 'seul', ajoute: false };

function offreDe(offre: Offre, compte?: OffreEspace['compte'], numeros?: number | null): OffreEspace {
  const droits = numeros === undefined ? DROITS[offre] : { ...DROITS[offre], limites: { ...DROITS[offre].limites, numeros } };
  return { offre, droits, retourEnBaseLe: null, agence: null, ...(compte ? { compte } : {}) };
}
function gelDe(o: OffreEspace, rang: number) {
  const lire = vi.fn(async () => rang);
  return { gel: creerGelNumeros({ offres: { offreDe: async () => o }, rang: lire }), lire };
}

describe('creerGelNumeros', () => {
  it('🔴 un espace seul ou principal n’est jamais gelé, et son rang n’est même pas lu', async () => {
    for (const offre of ['base', 'solo', 'pro'] as const) {
      const { gel, lire } = gelDe(offreDe(offre, SEUL), 7);
      expect(await gel.horsOffre('seul')).toBeNull();
      expect(lire).not.toHaveBeenCalled();
    }
  });

  it('un espace ajouté dans la limite de la formule est servi : rang 1 en Solo, rang 3 en Pro', async () => {
    expect(await gelDe(offreDe('solo', AJOUTE), 1).gel.horsOffre('e')).toBeNull();
    expect(await gelDe(offreDe('pro', AJOUTE), 3).gel.horsOffre('e')).toBeNull();
  });

  it('🔴 au-delà, il est gelé, avec la limite de la formule : rang 2 en Solo, rang 4 en Pro, rang 1 en Free', async () => {
    expect(await gelDe(offreDe('solo', AJOUTE), 2).gel.horsOffre('e')).toEqual({ limite: 'numeros', max: 2, offre: 'solo', rang: 2 });
    expect(await gelDe(offreDe('pro', AJOUTE), 4).gel.horsOffre('e')).toEqual({ limite: 'numeros', max: 4, offre: 'pro', rang: 4 });
    expect(await gelDe(offreDe('base', AJOUTE), 1).gel.horsOffre('e')).toEqual({ limite: 'numeros', max: 1, offre: 'base', rang: 1 });
  });

  it('🔴 jamais en Business ni en Entreprise, même au-delà d’un réglage : la limite n’y bloque que les ajouts', async () => {
    const business = gelDe(offreDe('business', AJOUTE), 50);
    expect(await business.gel.horsOffre('e')).toBeNull();
    expect(business.lire).not.toHaveBeenCalled();
    expect(await gelDe(offreDe('entreprise', AJOUTE, 6), 9).gel.horsOffre('e')).toBeNull();
  });

  it('sans limite de numéros, rien n’est gelé', async () => {
    expect(await gelDe(offreDe('pro', AJOUTE, null), 40).gel.horsOffre('e')).toBeNull();
  });

  it('🔴 offre illisible (le compte n’est pas dit) : rien n’est gelé pendant une panne', async () => {
    const { gel, lire } = gelDe(offreDe('entreprise'), 9);
    expect(await gel.horsOffre('e')).toBeNull();
    expect(lire).not.toHaveBeenCalled();
    expect(await gelDe(offreDe('base'), 9).gel.horsOffre('e')).toBeNull();
  });
});

describe('les restes du gel et du compte (lot 2, livraison B)', () => {
  it('🔴 le chat du site d’un espace gelé : un visiteur inconnu n’a pas de place, un contact connu garde la sienne', async () => {
    const { creerPlaceDuVisiteur } = await import('../src/comptes/gel');
    const lus: string[] = [];
    const place = creerPlaceDuVisiteur({
      gel: { horsOffre: async (t: string) => (t === 'gele' ? { limite: 'numeros' as const, max: 1, offre: 'base' as const, rang: 1 } : null) },
      contacts: {
        aUnePlace: async (t: string) => { lus.push(`place:${t}`); return true; },
        sansFicheActive: async (_t: string, waIds: readonly string[]) => waIds.filter((w) => w !== 'connu'),
      },
    });
    expect(await place('gele', 'inconnu')).toBe(false);
    expect(await place('gele', 'connu')).toBe(true);
    // Un espace servi : la règle d'avant, lue une fois.
    expect(await place('servi', 'inconnu')).toBe(true);
    expect(lus).toEqual(['place:servi']);
  });

  it('🔴 le serveur donne au chat du site la place qui connaît le gel', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('src/index.ts', 'utf8')).toMatch(/aUnePlace: creerPlaceDuVisiteur\(\{ gel: gelNumeros, contacts: contactStore \}\)/);
  });
});
