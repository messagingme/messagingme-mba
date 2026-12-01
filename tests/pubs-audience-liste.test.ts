import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  EMPREINTES_PAR_APPEL, empreinteNumero, empreintesDe, jobAudienceSchema, numeroPourMeta, refusDefinitif,
} from '../src/pubs/audience-liste';

/**
 * LES DÉCISIONS PURES DE LA POUSSÉE D'UNE AUDIENCE META (lot 1 du plan des audiences depuis un segment).
 *
 * 🔴 CE FICHIER GARDE LA PANNE LA PLUS SILENCIEUSE DU LOT. Si la normalisation du numéro s'écarte de celle de Meta,
 * l'audience se remplit d'empreintes qui ne correspondent à personne : Meta répond 200, compte les lignes reçues, ne
 * rejette rien, et le compte de l'audience est de toute façon un plancher d'affichage. Rien, nulle part, ne le dirait.
 * D'où une empreinte vérifiée contre un SHA-256 calculé autrement que par le code testé.
 */

describe('le numéro tel que Meta le veut', () => {
  it('ne garde que les chiffres, indicatif pays compris', () => {
    expect(numeroPourMeta('+33 6 12 34 56 78')).toBe('33612345678');
    expect(numeroPourMeta('+33-6-12-34-56-78')).toBe('33612345678');
    expect(numeroPourMeta('0033612345678')).toBe('0033612345678');
  });

  it('refuse ce qui ne peut pas être un numéro international', () => {
    expect(numeroPourMeta(null)).toBeNull();
    expect(numeroPourMeta(undefined)).toBeNull();
    expect(numeroPourMeta('')).toBeNull();
    // Sept chiffres : trop court pour porter un indicatif pays.
    expect(numeroPourMeta('+33 6 12 34')).toBeNull();
    // Seize chiffres : au-delà de ce qu'E.164 autorise.
    expect(numeroPourMeta('+3361234567890123')).toBeNull();
    expect(numeroPourMeta('pas un numéro')).toBeNull();
  });
});

describe('l’empreinte envoyée à Meta', () => {
  it('est le SHA-256 hexadécimal minuscule du numéro normalisé', () => {
    // Calculé ici, pas par le module : si les deux dérivaient ensemble, le test ne prouverait plus rien.
    const attendu = createHash('sha256').update('33612345678').digest('hex');
    expect(empreinteNumero('33612345678')).toBe(attendu);
    expect(empreinteNumero('33612345678')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('diffère si le numéro n’est pas normalisé de la même façon', () => {
    // La raison d'avoir UN point de passage : ces trois écritures du même numéro donnent trois empreintes.
    const nu = empreinteNumero('33612345678');
    expect(empreinteNumero('+33612345678')).not.toBe(nu);
    expect(empreinteNumero('0033612345678')).not.toBe(nu);
  });
});

describe('les empreintes d’une liste de numéros bruts', () => {
  it('écarte les numéros illisibles et dédoublonne', () => {
    // Deux écritures du même numéro : une seule empreinte, sinon Meta compterait deux lignes pour une personne.
    const out = empreintesDe(['+33 6 12 34 56 78', '0033612345678', '33612345678', null, '', 'abc', '+33 6 12 34']);
    expect(out).toEqual([
      empreinteNumero('33612345678'),
      empreinteNumero('0033612345678'),
    ]);
  });

  it('rend une liste vide quand rien n’est exploitable', () => {
    expect(empreintesDe([null, undefined, '', 'néant'])).toEqual([]);
  });
});

describe('le refus de Meta', () => {
  it('est définitif sur un 4xx qui n’est pas un 429', () => {
    // 400 : les Conditions des audiences non acceptées, ou l'audience disparue. 403 : un compte partagé en lecture.
    expect(refusDefinitif(400)).toBe(true);
    expect(refusDefinitif(403)).toBe(true);
    expect(refusDefinitif(404)).toBe(true);
  });

  it('n’est pas définitif sur un 429 ni sur un 5xx', () => {
    expect(refusDefinitif(429)).toBe(false);
    expect(refusDefinitif(500)).toBe(false);
    expect(refusDefinitif(503)).toBe(false);
  });
});

describe('le job de la file', () => {
  it('exige un identifiant d’audience en uuid', () => {
    expect(jobAudienceSchema.safeParse({ audiencePubId: '0b9c6d2e-1f4a-4a7b-8c3d-5e6f70819203' }).success).toBe(true);
    expect(jobAudienceSchema.safeParse({ audiencePubId: 'pas-un-uuid' }).success).toBe(false);
    expect(jobAudienceSchema.safeParse({}).success).toBe(false);
  });
});

describe('la taille d’un paquet', () => {
  it('reste sous ce que Meta a accepté à la mesure du 2026-12-01', () => {
    // 20 000 passaient ; on s'en tient à 10 000, le chiffre que Meta cite. Ce test dit que la marge est voulue.
    expect(EMPREINTES_PAR_APPEL).toBe(10_000);
  });
});
