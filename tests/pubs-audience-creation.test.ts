import { describe, it, expect, vi } from 'vitest';
import { DESCRIPTION_AUDIENCE, creerAudienceDepuisSegment } from '../src/pubs/audience-creation';
import type { AudiencePoussee } from '../src/pubs/audiences.pg';

/**
 * LA CRÉATION D'UNE AUDIENCE DEPUIS UN SEGMENT (lot 1 du plan des audiences depuis un segment).
 *
 * 🔴 L'ORDRE DES TROIS GESTES EST LE SUJET DE CE FICHIER, parce que c'est lui qui décide de ce qui reste quand ça
 * casse au milieu : Meta d'abord laisse au pire une audience vide dans le compte du client, visible et supprimable ;
 * l'inverse laisserait chez nous une ligne qui désigne une audience inexistante, que la poussée réessaierait contre un
 * 4xx. Et l'enfilement en dernier, parce qu'un job perdu se rattrape alors qu'une ligne jamais écrite est perdue.
 */

const LIGNE: AudiencePoussee = {
  id: '0b9c6d2e-1f4a-4a7b-8c3d-5e6f70819203',
  tenantId: 'espace-1',
  audienceId: '120000000000001',
  comptePubId: '470770632590992',
  nom: 'Mes clients',
  filtres: { tags: ['client'] },
  statut: 'en_cours',
  curseur: null,
  pousses: 0,
  recus: 0,
  invalides: 0,
  erreur: null,
  creeLe: new Date('2026-12-01T10:00:00Z'),
  majLe: new Date('2026-12-01T10:00:00Z'),
};

describe('créer une audience depuis un segment', () => {
  it('crée chez Meta, inscrit avec le compte rendu par Meta, puis enfile la poussée', async () => {
    const ordre: string[] = [];
    const creerChezMeta = vi.fn(async () => {
      ordre.push('meta');
      return { audienceId: '120000000000001', comptePubId: '470770632590992' };
    });
    const inscrire = vi.fn(async () => { ordre.push('inscrire'); return LIGNE; });
    const enfiler = vi.fn(async () => { ordre.push('enfiler'); });

    const creee = await creerAudienceDepuisSegment({ creerChezMeta, inscrire, enfiler })('espace-1', {
      nom: 'Mes clients', filtres: { tags: ['client'] }, creePar: 'user-7',
    });

    expect(ordre).toEqual(['meta', 'inscrire', 'enfiler']);
    expect(creerChezMeta).toHaveBeenCalledWith('espace-1', 'Mes clients', DESCRIPTION_AUDIENCE);
    // Le compte inscrit est celui sur lequel Meta a créé l'audience, pas une relecture de la connexion.
    expect(inscrire).toHaveBeenCalledWith('espace-1', {
      audienceId: '120000000000001',
      comptePubId: '470770632590992',
      nom: 'Mes clients',
      filtres: { tags: ['client'] },
      creePar: 'user-7',
    });
    expect(enfiler).toHaveBeenCalledWith({ audiencePubId: LIGNE.id });
    expect(creee).toBe(LIGNE);
  });

  it('n’inscrit rien et n’enfile rien si Meta refuse', async () => {
    const inscrire = vi.fn(async () => LIGNE);
    const enfiler = vi.fn(async () => undefined);
    const creer = creerAudienceDepuisSegment({
      creerChezMeta: async () => { throw new Error('Conditions des audiences non acceptées'); },
      inscrire,
      enfiler,
    });

    await expect(creer('espace-1', { nom: 'Mes clients', filtres: {}, creePar: null }))
      .rejects.toThrow('Conditions des audiences non acceptées');
    expect(inscrire).not.toHaveBeenCalled();
    expect(enfiler).not.toHaveBeenCalled();
  });

  it('n’enfile rien si l’inscription échoue : l’audience vide chez Meta est le moindre reste', async () => {
    const enfiler = vi.fn(async () => undefined);
    const creer = creerAudienceDepuisSegment({
      creerChezMeta: async () => ({ audienceId: '120000000000001', comptePubId: '470770632590992' }),
      inscrire: async () => { throw new Error('base indisponible'); },
      enfiler,
    });

    await expect(creer('espace-1', { nom: 'Mes clients', filtres: {}, creePar: null }))
      .rejects.toThrow('base indisponible');
    expect(enfiler).not.toHaveBeenCalled();
  });
});
