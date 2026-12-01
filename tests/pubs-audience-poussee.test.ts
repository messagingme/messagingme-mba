import { describe, it, expect, vi, type Mock } from 'vitest';
import { ErreurGraph } from '../src/meta/graph';
import { PasDeConnexionPub } from '../src/pubs/connexion';
import { EMPREINTES_PAR_APPEL, empreinteNumero } from '../src/pubs/audience-liste';
import { creerTravailAudience, type DepsPousseeAudience } from '../src/pubs/audience-poussee';
import type { AudiencePoussee, NumeroAPousser } from '../src/pubs/audiences.pg';

/**
 * LE TRAVAIL DE LA FILE `audience-push` (lot 1 du plan des audiences depuis un segment).
 *
 * Ce qui est exercé ici, ce sont les décisions que personne ne verrait échouer en production : un paquet plein doit se
 * réenfiler (sinon la poussée s'arrête au premier 10 000 et l'audience est silencieusement incomplète), un refus
 * définitif ne doit PAS lever (sinon cinq réessais et une DLQ pour un refus qui ne changera pas), un échec passager
 * doit lever (sinon le paquet est perdu sans trace), et un curseur dépassé doit arrêter le job (sinon deux jobs se
 * relancent l'un l'autre, les files de ce dépôt ne dédoublonnant rien).
 */

const AUDIENCE: AudiencePoussee = {
  id: '0b9c6d2e-1f4a-4a7b-8c3d-5e6f70819203',
  tenantId: 'espace-1',
  audienceId: '120000000000001',
  comptePubId: '470770632590992',
  nom: 'Mes clients',
  filtres: {},
  statut: 'en_cours',
  curseur: null,
  pousses: 0,
  recus: 0,
  invalides: 0,
  erreur: null,
  creeLe: new Date('2026-12-01T10:00:00Z'),
  majLe: new Date('2026-12-01T10:00:00Z'),
};

/** Une page de contacts, dont les identifiants croissent : c'est l'ordre dans lequel la poussée les lit. */
function page(n: number, debut = 0): NumeroAPousser[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `0b9c6d2e-1f4a-4a7b-8c3d-${String(500000000000 + debut + i)}`,
    numero: `+3361234${String(1000 + debut + i).slice(-4)}`,
  }));
}

/**
 * Les dépendances du travail, surchargeables.
 *
 * ⚠️ Les espions rendus sont lus SUR L'OBJET FINAL, après les surcharges, jamais les variables locales : les lire
 * avant rendait un espion que le travail n'appelait pas, et le test échouait sur « 0 appel » alors que le code était
 * juste (vécu en écrivant ce fichier).
 */
function deps(over: Partial<DepsPousseeAudience> = {}, audience: AudiencePoussee = AUDIENCE): {
  d: DepsPousseeAudience;
  pousser: Mock;
  avancer: Mock;
  terminer: Mock;
  noterEchec: Mock;
  enfiler: Mock;
} {
  const d: DepsPousseeAudience = {
    lire: async () => audience,
    numerosApres: async () => [],
    pousser: vi.fn(async () => ({ recus: 0, invalides: 0 })),
    avancer: vi.fn(async () => true),
    terminer: vi.fn(async () => undefined),
    noterEchec: vi.fn(async () => undefined),
    enfiler: vi.fn(async () => undefined),
    ...over,
  };
  return {
    d,
    pousser: d.pousser as unknown as Mock,
    avancer: d.avancer as unknown as Mock,
    terminer: d.terminer as unknown as Mock,
    noterEchec: d.noterEchec as unknown as Mock,
    enfiler: d.enfiler as unknown as Mock,
  };
}

const JOB = { audiencePubId: AUDIENCE.id };

describe('poussée d’une audience : ce qui s’arrête tout de suite', () => {
  it('ne fait rien d’un job illisible', async () => {
    const { d, pousser, terminer } = deps();
    await creerTravailAudience(d)({ pas: 'un job' });
    expect(pousser).not.toHaveBeenCalled();
    expect(terminer).not.toHaveBeenCalled();
  });

  it('ne fait rien quand l’audience a disparu', async () => {
    const { d, pousser } = deps({ lire: async () => null });
    await creerTravailAudience(d)(JOB);
    expect(pousser).not.toHaveBeenCalled();
  });

  it.each(['a_jour', 'echec'] as const)('ne fait rien quand l’audience est %s', async (statut) => {
    const { d, pousser } = deps({}, { ...AUDIENCE, statut });
    await creerTravailAudience(d)(JOB);
    expect(pousser).not.toHaveBeenCalled();
  });
});

describe('poussée d’une audience : le segment épuisé', () => {
  it('termine l’audience quand plus aucun contact ne suit le curseur', async () => {
    const { d, terminer, pousser, enfiler } = deps({ numerosApres: async () => [] });
    await creerTravailAudience(d)(JOB);
    expect(terminer).toHaveBeenCalledWith(AUDIENCE.id);
    expect(pousser).not.toHaveBeenCalled();
    expect(enfiler).not.toHaveBeenCalled();
  });
});

describe('poussée d’une audience : les paquets', () => {
  it('pousse les empreintes, avance le curseur et finit sur une page partielle', async () => {
    const lignes = page(3);
    const { d, pousser, avancer, enfiler } = deps({
      numerosApres: async () => lignes,
      pousser: vi.fn(async () => ({ recus: 3, invalides: 0 })),
    });
    await creerTravailAudience(d)(JOB);

    expect(pousser).toHaveBeenCalledWith('espace-1', '120000000000001', [
      empreinteNumero('33612341000'), empreinteNumero('33612341001'), empreinteNumero('33612341002'),
    ]);
    expect(avancer).toHaveBeenCalledWith(AUDIENCE.id, {
      curseur: lignes[2]!.id, pousses: 3, recus: 3, invalides: 0, fini: true,
    });
    // Page partielle : le segment est épuisé, rien à réenfiler.
    expect(enfiler).not.toHaveBeenCalled();
  });

  it('se réenfile quand la page est pleine : il peut rester des contacts', async () => {
    const lignes = page(EMPREINTES_PAR_APPEL);
    const { d, avancer, enfiler } = deps({ numerosApres: async () => lignes });
    await creerTravailAudience(d)(JOB);

    expect(avancer).toHaveBeenCalledWith(AUDIENCE.id, expect.objectContaining({ fini: false }));
    expect(enfiler).toHaveBeenCalledWith({ audiencePubId: AUDIENCE.id });
  });

  it('avance le curseur SANS appeler Meta quand toute la page est illisible', async () => {
    // Une page de fiches dont aucun numéro n'est exploitable : sans avancée du curseur, elle serait relue à l'infini.
    const lignes: NumeroAPousser[] = [
      { id: '0b9c6d2e-1f4a-4a7b-8c3d-500000000001', numero: 'néant' },
      { id: '0b9c6d2e-1f4a-4a7b-8c3d-500000000002', numero: '123' },
    ];
    const { d, pousser, avancer } = deps({ numerosApres: async () => lignes });
    await creerTravailAudience(d)(JOB);

    expect(pousser).not.toHaveBeenCalled();
    expect(avancer).toHaveBeenCalledWith(AUDIENCE.id, {
      curseur: lignes[1]!.id, pousses: 2, recus: 0, invalides: 0, fini: true,
    });
  });

  it('s’arrête sans réenfiler quand un autre job est passé plus loin', async () => {
    // `avancer` rend `false` : le curseur de la ligne est déjà au-delà. Réenfiler ferait deux jobs qui se relancent.
    const { d, enfiler } = deps({
      numerosApres: async () => page(EMPREINTES_PAR_APPEL),
      avancer: vi.fn(async () => false),
    });
    await creerTravailAudience(d)(JOB);
    expect(enfiler).not.toHaveBeenCalled();
  });
});

describe('poussée d’une audience : les refus de Meta', () => {
  it('marque l’audience en échec, sans lever, sur un refus définitif', async () => {
    const { d, noterEchec, avancer, enfiler } = deps({
      numerosApres: async () => page(2),
      pousser: vi.fn(async () => { throw new ErreurGraph(400, 2650, 'audience introuvable'); }),
    });
    await expect(creerTravailAudience(d)(JOB)).resolves.toBeUndefined();
    expect(noterEchec).toHaveBeenCalledWith(AUDIENCE.id, 'meta 400 : audience introuvable');
    expect(avancer).not.toHaveBeenCalled();
    expect(enfiler).not.toHaveBeenCalled();
  });

  it('marque l’audience en échec quand la connexion publicitaire a été défaite', async () => {
    // Aucun des cinq essais de pg-boss ne retrouvera un jeton que l'espace a retiré.
    const { d, noterEchec } = deps({
      numerosApres: async () => page(2),
      pousser: vi.fn(async () => { throw new PasDeConnexionPub(); }),
    });
    await expect(creerTravailAudience(d)(JOB)).resolves.toBeUndefined();
    expect(noterEchec).toHaveBeenCalledTimes(1);
  });

  it.each([429, 500, 503])('lève sur un échec passager (%i), pour que pg-boss réessaie', async (statut) => {
    const { d, noterEchec, avancer } = deps({
      numerosApres: async () => page(2),
      pousser: vi.fn(async () => { throw new ErreurGraph(statut, null, 'plus tard'); }),
    });
    await expect(creerTravailAudience(d)(JOB)).rejects.toThrow('plus tard');
    expect(noterEchec).not.toHaveBeenCalled();
    expect(avancer).not.toHaveBeenCalled();
  });

  it('lève sur une panne qui n’est pas un refus de Meta', async () => {
    const { d, noterEchec } = deps({
      numerosApres: async () => page(2),
      pousser: vi.fn(async () => { throw new Error('ECONNRESET'); }),
    });
    await expect(creerTravailAudience(d)(JOB)).rejects.toThrow('ECONNRESET');
    expect(noterEchec).not.toHaveBeenCalled();
  });
});

describe('poussée d’une audience : ce que Meta a compté', () => {
  it('note les lignes rejetées par Meta plutôt que ce qu’on croit avoir envoyé', async () => {
    const { d, avancer } = deps({
      numerosApres: async () => page(4),
      pousser: vi.fn(async () => ({ recus: 3, invalides: 1 })),
    });
    await creerTravailAudience(d)(JOB);
    expect(avancer).toHaveBeenCalledWith(AUDIENCE.id, expect.objectContaining({ pousses: 4, recus: 3, invalides: 1 }));
  });
});
