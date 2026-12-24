import { describe, it, expect } from 'vitest';
import { unMessageDePlus, unVisiteurDePlus, type PlafondsDuChat } from '../src/chat-site/plafonds';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';
import { schema } from '../src/config';

/**
 * LES PLAFONDS DE LA PORTE DU CHAT (lot 2). Le vrai compteur d'une copie, aux mêmes règles que celui de la base : ce qui se vérifie
 * ici, c'est QUI partage un compteur avec qui.
 */
const P: PlafondsDuChat = { messagesParMinute: 2, messagesParJour: 3, nouveauxParReseau: 2, nouveauxParEspace: 3, fichiersParJour: 1 };
const V1 = `site_${'a'.repeat(32)}`;
const V2 = `site_${'b'.repeat(32)}`;

describe('les plafonds du chat', () => {
  it('un visiteur est freiné à la minute, puis au jour, sans freiner le voisin', async () => {
    let t = 0;
    const c = new CompteurDebitMemoire(() => t);
    expect([await unMessageDePlus(c, P, V1), await unMessageDePlus(c, P, V1), await unMessageDePlus(c, P, V1)]).toEqual([true, true, false]);
    expect(await unMessageDePlus(c, P, V2)).toBe(true);
    t = 60_000;
    // Le troisième de la journée passe, le quatrième non : la minute s'est rouverte, pas le jour.
    expect([await unMessageDePlus(c, P, V1), await unMessageDePlus(c, P, V1)]).toEqual([true, false]);
  });

  it('🔴 un réseau qui a épuisé ses nouveaux visiteurs n’en ferme ni un autre, ni un autre espace', async () => {
    const c = new CompteurDebitMemoire(() => 0);
    expect([await unVisiteurDePlus(c, P, 't1', 'r1'), await unVisiteurDePlus(c, P, 't1', 'r1'), await unVisiteurDePlus(c, P, 't1', 'r1')]).toEqual([true, true, false]);
    expect(await unVisiteurDePlus(c, P, 't1', 'r2')).toBe(true);
    // L'espace a maintenant ses trois visiteurs de l'heure : tous réseaux confondus, il n'en prend plus.
    expect(await unVisiteurDePlus(c, P, 't1', 'r3')).toBe(false);
    expect(await unVisiteurDePlus(c, P, 't2', 'r1')).toBe(true);
  });

  it('l’adresse du réseau n’est jamais écrite en clair', async () => {
    const cles: string[] = [];
    await unVisiteurDePlus({ compter: async (l) => { cles.push(...l.map((x) => x.cle)); return { accepte: true, maintenantMs: 0, fenetres: [] }; } }, P, 't1', '203.0.113.7');
    expect(cles).toHaveLength(2);
    expect(cles.join(' ')).not.toContain('203.0.113.7');
  });

  it('0 retire une fenêtre, et les deux retirées ne comptent plus rien', async () => {
    const c = new CompteurDebitMemoire(() => 0);
    const sansMinute = { ...P, messagesParMinute: 0 };
    expect([await unMessageDePlus(c, sansMinute, V1), await unMessageDePlus(c, sansMinute, V1), await unMessageDePlus(c, sansMinute, V1), await unMessageDePlus(c, sansMinute, V1)])
      .toEqual([true, true, true, false]);
    const muet = { compter: async (): Promise<never> => { throw new Error('ne devrait pas compter'); } };
    expect(await unMessageDePlus(muet, { ...P, messagesParMinute: 0, messagesParJour: 0 }, V1)).toBe(true);
    // Une base muette, elle, se voit : la file où le message irait est la même.
    await expect(unMessageDePlus(muet, P, V1)).rejects.toThrow('ne devrait pas compter');
  });
});

describe('les réglages du chat dans la configuration', () => {
  const lire = (v: Record<string, string> = {}) => schema.safeParse(v);

  it('par défaut, le chat est fermé à tous, et ses plafonds sont posés', () => {
    const r = lire();
    expect(r.success && r.data).toMatchObject({
      CHAT_SITE_ESPACES: '', CHAT_SITE_MESSAGES_PAR_MINUTE: 20, CHAT_SITE_MESSAGES_PAR_JOUR: 200,
      CHAT_SITE_NOUVEAUX_PAR_RESEAU: 20, CHAT_SITE_NOUVEAUX_PAR_ESPACE: 200, TURNSTILE_SITE_KEY: '',
    });
  });

  it('🔴 une liste d’espaces illisible est refusée au chargement, jamais lue comme « tous »', () => {
    expect(lire({ CHAT_SITE_ESPACES: 'tous' }).success).toBe(false);
    expect(lire({ CHAT_SITE_ESPACES: ' 0b8b2a3e-1c4d-4e5f-8a9b-0c1d2e3f4a5b , 1c9c3b4f-2d5e-4f60-9bac-1d2e3f4a5b6c ' }).success).toBe(true);
  });
});
