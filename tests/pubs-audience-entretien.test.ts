import { describe, it, expect, vi, type Mock } from 'vitest';
import {
  AGE_ENTRETIEN_MINUTES, AGE_REPRISE_MINUTES, creerEntretienAudiences, type DepsEntretienAudiences,
} from '../src/pubs/audience-entretien';
import { empreinteNumero } from '../src/pubs/audience-liste';
import type { AudiencePoussee } from '../src/pubs/audiences.pg';

/**
 * L'ENTRETIEN DES AUDIENCES META (lot 2).
 *
 * 🔴 CE QUE CE FICHIER GARDE AVANT TOUT : l'ORDRE des deux gestes. Le retrait des désabonnés passe AVANT la
 * repoussée du segment, et la repoussée ne part PAS si le retrait a échoué. Inverser, ou continuer malgré l'échec,
 * rajouterait tout le segment dans une audience dont les désabonnés ne sont pas sortis : c'est exactement la
 * sollicitation interdite que ce lot existe pour empêcher, et aucun type ne l'attrape.
 */

const AUDIENCE: AudiencePoussee = {
  id: '0b9c6d2e-1f4a-4a7b-8c3d-5e6f70819203',
  tenantId: 'espace-1',
  audienceId: '120000000000001',
  comptePubId: '470770632590992',
  nom: 'Mes clients',
  filtres: {},
  statut: 'a_jour',
  curseur: '0b9c6d2e-1f4a-4a7b-8c3d-500000000009',
  pousses: 73,
  recus: 73,
  invalides: 0,
  erreur: null,
  creeLe: new Date('2026-12-01T10:00:00Z'),
  majLe: new Date('2026-11-30T10:00:00Z'),
};

function deps(over: Partial<DepsEntretienAudiences> = {}): {
  d: DepsEntretienAudiences;
  retirer: Mock; rouvrir: Mock; enfiler: Mock; noterErreurEntretien: Mock; sortantsDuSegment: Mock;
} {
  const d: DepsEntretienAudiences = {
    aEntretenir: async () => [],
    aReprendre: async () => [],
    sortantsDuSegment: vi.fn(async () => []),
    rouvrir: vi.fn(async () => true),
    noterErreurEntretien: vi.fn(async () => undefined),
    retirer: vi.fn(async () => ({ recus: 0, invalides: 0 })),
    enfiler: vi.fn(async () => undefined),
    ...over,
  };
  return {
    d,
    retirer: d.retirer as unknown as Mock,
    rouvrir: d.rouvrir as unknown as Mock,
    enfiler: d.enfiler as unknown as Mock,
    noterErreurEntretien: d.noterErreurEntretien as unknown as Mock,
    sortantsDuSegment: d.sortantsDuSegment as unknown as Mock,
  };
}

describe('entretien : l’ordre des deux gestes', () => {
  it('retire les sortants AVANT de rouvrir et de réenfiler', async () => {
    const ordre: string[] = [];
    const { d } = deps({
      aEntretenir: async () => [AUDIENCE],
      sortantsDuSegment: vi.fn(async () => ['+33600000803']),
      retirer: vi.fn(async () => { ordre.push('retirer'); return { recus: 1, invalides: 0 }; }),
      rouvrir: vi.fn(async () => { ordre.push('rouvrir'); return true; }),
      enfiler: vi.fn(async () => { ordre.push('enfiler'); }),
    });

    const bilan = await creerEntretienAudiences(d)();

    expect(ordre).toEqual(['retirer', 'rouvrir', 'enfiler']);
    expect(bilan).toEqual({ entretenues: 1, reprises: 0, retires: 1, echecs: 0 });
  });

  it('retire les EMPREINTES des sortants, pas leurs numéros', async () => {
    const { d, retirer } = deps({
      aEntretenir: async () => [AUDIENCE],
      sortantsDuSegment: vi.fn(async () => ['+33 6 00 00 08 03', '+33600000804']),
    });
    await creerEntretienAudiences(d)();
    expect(retirer).toHaveBeenCalledWith('espace-1', '120000000000001', [
      empreinteNumero('33600000803'), empreinteNumero('33600000804'),
    ]);
  });

  it('🔴 ne repousse RIEN quand le retrait échoue', async () => {
    // Sans cette garde, le segment entier repartirait dans une audience dont les désabonnés ne sont pas sortis.
    const { d, rouvrir, enfiler, noterErreurEntretien } = deps({
      aEntretenir: async () => [AUDIENCE],
      sortantsDuSegment: vi.fn(async () => ['+33600000803']),
      retirer: vi.fn(async () => { throw new Error('meta 500'); }),
    });

    const bilan = await creerEntretienAudiences(d)();

    expect(rouvrir).not.toHaveBeenCalled();
    expect(enfiler).not.toHaveBeenCalled();
    expect(noterErreurEntretien).toHaveBeenCalledWith(AUDIENCE.id, 'entretien : meta 500');
    expect(bilan.echecs).toBe(1);
    expect(bilan.entretenues).toBe(0);
  });

  it('n’appelle pas Meta quand l’espace n’a aucun sortant', async () => {
    const { d, retirer, enfiler } = deps({ aEntretenir: async () => [AUDIENCE] });
    const bilan = await creerEntretienAudiences(d)();
    expect(retirer).not.toHaveBeenCalled();
    expect(enfiler).toHaveBeenCalledWith({ audiencePubId: AUDIENCE.id });
    expect(bilan.entretenues).toBe(1);
  });

  it('n’enfile pas quand un autre passage a déjà rouvert l’audience', async () => {
    const { d, enfiler } = deps({
      aEntretenir: async () => [AUDIENCE],
      rouvrir: vi.fn(async () => false),
    });
    const bilan = await creerEntretienAudiences(d)();
    expect(enfiler).not.toHaveBeenCalled();
    expect(bilan.entretenues).toBe(0);
  });
});

describe('entretien : les passages restés en route', () => {
  it('réenfile sans rouvrir, pour que la poussée reprenne à son curseur', async () => {
    const enCours: AudiencePoussee = { ...AUDIENCE, statut: 'en_cours' };
    const { d, rouvrir, enfiler, retirer } = deps({ aReprendre: async () => [enCours] });

    const bilan = await creerEntretienAudiences(d)();

    expect(enfiler).toHaveBeenCalledWith({ audiencePubId: enCours.id });
    // 🔴 Ni rouvrir (le curseur serait perdu et le segment repoussé du début), ni retrait (ce n'est pas un entretien).
    expect(rouvrir).not.toHaveBeenCalled();
    expect(retirer).not.toHaveBeenCalled();
    expect(bilan).toEqual({ entretenues: 0, reprises: 1, retires: 0, echecs: 0 });
  });
});

describe('entretien : un échec n’emporte pas les autres', () => {
  it('continue sur l’audience suivante après une audience en échec', async () => {
    const seconde: AudiencePoussee = { ...AUDIENCE, id: '0b9c6d2e-1f4a-4a7b-8c3d-5e6f70819204', tenantId: 'espace-2' };
    const { d, enfiler } = deps({
      aEntretenir: async () => [AUDIENCE, seconde],
      sortantsDuSegment: vi.fn(async () => ['+33600000803']),
      retirer: vi.fn(async (tenantId: string) => {
        if (tenantId === 'espace-1') throw new Error('aucune connexion publicitaire pour cet espace');
        return { recus: 1, invalides: 0 };
      }) as unknown as DepsEntretienAudiences['retirer'],
    });

    const bilan = await creerEntretienAudiences(d)();

    expect(bilan.echecs).toBe(1);
    expect(bilan.entretenues).toBe(1);
    expect(enfiler).toHaveBeenCalledWith({ audiencePubId: seconde.id });
    expect(enfiler).toHaveBeenCalledTimes(1);
  });
});

describe('entretien : les deux âges', () => {
  it('demande les audiences dues avec l’âge d’entretien, et les reprises avec le leur', async () => {
    const aEntretenir = vi.fn(async () => []);
    const aReprendre = vi.fn(async () => []);
    await creerEntretienAudiences(deps({ aEntretenir, aReprendre }).d)();
    expect(aEntretenir).toHaveBeenCalledWith(AGE_ENTRETIEN_MINUTES, expect.any(Number));
    expect(aReprendre).toHaveBeenCalledWith(AGE_REPRISE_MINUTES, expect.any(Number));
  });

  it('une audience n’est entretenue qu’une fois par jour, Meta prenant jusqu’à 24 h', () => {
    expect(AGE_ENTRETIEN_MINUTES).toBe(20 * 60);
    expect(AGE_REPRISE_MINUTES).toBeLessThan(AGE_ENTRETIEN_MINUTES);
  });
});
