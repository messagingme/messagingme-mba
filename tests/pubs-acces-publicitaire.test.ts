import { describe, expect, it, vi } from 'vitest';
import { creerAccesPublicitaire } from '../src/pubs/acces-publicitaire';
import type { GestesConnexionPub } from '../src/pubs/connexion';

describe('accès publicitaire', () => {
  it('appelle Meta avec le compte et le jeton fournis par la connexion de cet espace', async () => {
    const audiences = vi.fn(async () => ({ audiences: [], tronquee: false }));
    const creerAudienceListe = vi.fn(async () => '120000000000001');
    const ajouterEmpreintes = vi.fn(async () => ({ recus: 2, invalides: 0 }));
    const meta = {
      jetonDePage: vi.fn(async () => null),
      televerserImage: vi.fn(async () => 'hash'),
      etatVideo: vi.fn(async () => ({ etat: 'prete' as const, progression: 100 })),
      vignetteVideo: vi.fn(async () => 'hash'),
      etatAudiences: vi.fn(async () => new Map()),
      creerCampagne: vi.fn(async () => 'campagne'),
      creerEnsemble: vi.fn(async () => 'ensemble'),
      creerCrea: vi.fn(async () => 'crea'),
      creerPub: vi.fn(async () => 'pub'),
      supprimerCampagne: vi.fn(async () => undefined),
      demarrerDepotVideo: vi.fn(async () => ({ videoId: 'video', sessionId: 'session', debut: 0, fin: 0 })),
      transfererMorceauVideo: vi.fn(async () => ({ debut: 0, fin: 0 })),
      terminerDepotVideo: vi.fn(async () => undefined),
      audiences,
      creerAudienceListe,
      ajouterEmpreintes,
      changerStatut: vi.fn(async () => undefined),
    };
    const publicites = {
      lire: vi.fn(async () => null),
      comptesDeLaCampagne: vi.fn(async () => ({
        depense: null, clics: null, impressions: null, couverture: null,
        leads: 0, qualifies: 0, nonPrisEnCharge: 0,
      })),
      ouvrir: vi.fn(async () => 'id'),
      noterIds: vi.fn(async () => undefined),
      marquerEtat: vi.fn(async () => undefined),
      memoriserPub: vi.fn(async () => undefined),
      creerAutomation: vi.fn(async () => 'automation'),
      supprimerAutomation: vi.fn(async () => undefined),
      allumerAutomation: vi.fn(async () => true),
      noterStatutMeta: vi.fn(async () => undefined),
    };
    const appelerMeta = async <T>(appel: (jeton: string) => Promise<T>): Promise<T> => appel('jeton-espace');
    const connexion: Pick<GestesConnexionPub, 'avecConfiguration' | 'avecJeton'> = {
      avecConfiguration: async (_tenantId, action) => action({
        comptePubId: 'act_123', pageId: 'page_456', appelerMeta,
      }),
      avecJeton: async (_tenantId, action) => action(appelerMeta),
    };
    const acces = creerAccesPublicitaire({
      connexion, meta, publicites,
      numeroWhatsApp: async () => '+33 6 12 34 56 78',
    });

    await acces.audiences('espace-1');

    expect(audiences).toHaveBeenCalledWith('act_123', 'jeton-espace');
  });

  /**
   * 🔴 Les deux gestes d'audience ne prennent PAS la même chose à la connexion, et s'en tromper casse en production
   * sans casser un test : la création a besoin du COMPTE publicitaire (l'audience naît dedans), la poussée n'a besoin
   * que du JETON (l'audience est déjà désignée par son identifiant chez Meta). Le compte rendu par la création est
   * celui sur lequel elle a eu lieu, pour que la poussée ne dépende pas d'une connexion qui aurait changé entre-temps.
   */
  it('crée l’audience sur le compte de la connexion, et pousse les empreintes avec le seul jeton', async () => {
    const creerAudienceListe = vi.fn(async () => '120000000000001');
    const ajouterEmpreintes = vi.fn(async () => ({ recus: 2, invalides: 0 }));
    const meta = {
      jetonDePage: vi.fn(async () => null),
      televerserImage: vi.fn(async () => 'hash'),
      etatVideo: vi.fn(async () => ({ etat: 'prete' as const, progression: 100 })),
      vignetteVideo: vi.fn(async () => 'hash'),
      etatAudiences: vi.fn(async () => new Map()),
      creerCampagne: vi.fn(async () => 'campagne'),
      creerEnsemble: vi.fn(async () => 'ensemble'),
      creerCrea: vi.fn(async () => 'crea'),
      creerPub: vi.fn(async () => 'pub'),
      supprimerCampagne: vi.fn(async () => undefined),
      demarrerDepotVideo: vi.fn(async () => ({ videoId: 'video', sessionId: 'session', debut: 0, fin: 0 })),
      transfererMorceauVideo: vi.fn(async () => ({ debut: 0, fin: 0 })),
      terminerDepotVideo: vi.fn(async () => undefined),
      audiences: vi.fn(async () => ({ audiences: [], tronquee: false })),
      creerAudienceListe,
      ajouterEmpreintes,
      changerStatut: vi.fn(async () => undefined),
    };
    const publicites = {
      lire: vi.fn(async () => null),
      comptesDeLaCampagne: vi.fn(async () => ({
        depense: null, clics: null, impressions: null, couverture: null,
        leads: 0, qualifies: 0, nonPrisEnCharge: 0,
      })),
      ouvrir: vi.fn(async () => 'id'),
      noterIds: vi.fn(async () => undefined),
      marquerEtat: vi.fn(async () => undefined),
      memoriserPub: vi.fn(async () => undefined),
      creerAutomation: vi.fn(async () => 'automation'),
      supprimerAutomation: vi.fn(async () => undefined),
      allumerAutomation: vi.fn(async () => true),
      noterStatutMeta: vi.fn(async () => undefined),
    };
    const appelerMeta = async <T>(appel: (jeton: string) => Promise<T>): Promise<T> => appel('jeton-espace');
    const connexion: Pick<GestesConnexionPub, 'avecConfiguration' | 'avecJeton'> = {
      avecConfiguration: async (_tenantId, action) => action({
        comptePubId: 'act_123', pageId: 'page_456', appelerMeta,
      }),
      avecJeton: async (_tenantId, action) => action(appelerMeta),
    };
    const acces = creerAccesPublicitaire({
      connexion, meta, publicites,
      numeroWhatsApp: async () => '+33 6 12 34 56 78',
    });

    const creee = await acces.creerAudience('espace-1', 'Mes clients', 'description');
    expect(creerAudienceListe).toHaveBeenCalledWith('act_123', 'jeton-espace', 'Mes clients', 'description');
    expect(creee).toEqual({ audienceId: '120000000000001', comptePubId: 'act_123' });

    const compte = await acces.pousserEmpreintes('espace-1', '120000000000001', ['aa', 'bb']);
    expect(ajouterEmpreintes).toHaveBeenCalledWith('120000000000001', 'jeton-espace', ['aa', 'bb']);
    expect(compte).toEqual({ recus: 2, invalides: 0 });
  });
});
