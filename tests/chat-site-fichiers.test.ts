import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import type { ContenuDuSite, FichierDuSite } from '../src/chat-site/contenu';
import { creerOuvreurDeFichiers, fichierDe, lireNomDeFichier, plageDemandee, pourLePanneau, type DepsFichiers } from '../src/chat-site/fichiers';

/**
 * LES FICHIERS D'UN MESSAGE DU SITE (lot 2). 🔴 L'adresse d'un fichier EST l'autorité : retouchée, périmée ou prise chez un autre
 * espace, elle n'ouvre rien, et celle où nous lisons le fichier ne sort jamais.
 */
const T = '0b8b2a3e-1c4d-4e5f-8a9b-0c1d2e3f4a5b';
const AUTRE = '1c9c3b4f-2d5e-4f60-9bac-1d2e3f4a5b6c';
const SECRET = 'un-secret-de-test-assez-long';
const MESSAGE = 'site:7f3b0c1e-55aa-4b7e-9f0d-2f6a1b9c8d7e';
const MAINTENANT = Date.parse('2026-12-24T09:07:00Z');
const MINUTE = 60_000;

const contenu: ContenuDuSite = {
  texte: 'Voici', fichier: { type: 'image', adresse: 'https://api.exemple.test/m/secret.png', nom: 'plan.png' },
  cartes: [
    { texte: 'Un', fichier: { type: 'image', adresse: 'https://cdn.exemple.test/1.jpg' }, boutons: [] },
    { texte: 'Deux', fichier: { type: 'video', adresse: 'https://cdn.exemple.test/2.mp4' }, boutons: [] },
  ],
};

describe('le nom signé d’un fichier', () => {
  const servi = pourLePanneau(contenu, T, MESSAGE, SECRET, MAINTENANT);

  it('🔴 aucune adresse à nous ni au client ne sort, et chaque nom retrouve son fichier', () => {
    expect(JSON.stringify(servi)).not.toMatch(/https?:|exemple\.test/);
    expect(servi).toMatchObject({ texte: 'Voici', fichier: { type: 'image', nom: 'plan.png' }, cartes: [{ texte: 'Un' }, { texte: 'Deux' }] });
    const places = [servi.fichier!, ...servi.cartes!.map((c) => c.fichier)].map((f) => lireNomDeFichier(f.adresse, T, SECRET, MAINTENANT));
    expect(places).toEqual([0, 1, 2].map((place) => ({ messageId: MESSAGE, place })));
    expect([0, 1, 2, 3].map((p) => fichierDe(contenu, p)?.adresse ?? null)).toEqual([
      'https://api.exemple.test/m/secret.png', 'https://cdn.exemple.test/1.jpg', 'https://cdn.exemple.test/2.mp4', null,
    ]);
  });

  it('🔴 un autre espace, un autre secret, une place ou une échéance retouchée n’ouvrent rien', () => {
    const nom = servi.fichier!.adresse;
    const [message, , echeance, sig] = nom.split('.');
    expect(lireNomDeFichier(nom, AUTRE, SECRET, MAINTENANT)).toBeNull();
    expect(lireNomDeFichier(nom, T, 'un-autre-secret', MAINTENANT)).toBeNull();
    expect(lireNomDeFichier(nom, T, '', MAINTENANT)).toBeNull();
    for (const faux of ['', 'x', `${message}.1.${echeance}.${sig}`, `${message}.0.${echeance}z.${sig}`, `${nom}a`, nom.slice(0, -1)]) {
      expect(lireNomDeFichier(faux, T, SECRET, MAINTENANT), faux).toBeNull();
    }
  });

  it('il vaut entre un quart d’heure et une demi-heure, et reste le même tout un quart d’heure', () => {
    const nom = servi.fichier!.adresse;
    expect(pourLePanneau(contenu, T, MESSAGE, SECRET, MAINTENANT + 7 * MINUTE).fichier!.adresse).toBe(nom);
    expect(pourLePanneau(contenu, T, MESSAGE, SECRET, MAINTENANT + 8 * MINUTE).fichier!.adresse).not.toBe(nom);
    expect(lireNomDeFichier(nom, T, SECRET, MAINTENANT + 22 * MINUTE)).not.toBeNull();
    expect(lireNomDeFichier(nom, T, SECRET, MAINTENANT + 23 * MINUTE)).toBeNull();
  });

  it('un message sans fichier sort tel quel', () => {
    expect(pourLePanneau({ texte: 'Bonjour', boutons: [{ id: 'btn:0', texte: 'Oui' }] }, T, MESSAGE, SECRET, MAINTENANT))
      .toEqual({ texte: 'Bonjour', boutons: [{ id: 'btn:0', texte: 'Oui' }] });
  });
});

describe('ouvrir un fichier', () => {
  beforeEach(() => { vi.useFakeTimers({ now: MAINTENANT }); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  const image = (n: number | string): FichierDuSite => ({ type: 'image', adresse: `https://cdn.exemple.test/${n}.png` });
  /** Un ouvreur dont chaque téléchargement rend dix octets, et ce qu'il a demandé. */
  const monter = (telecharger?: DepsFichiers['telecharger'], octetsMax?: number) => {
    const demandes: string[] = [];
    const bibliotheque: string[] = [];
    const ouvrir = creerOuvreurDeFichiers({
      mediatheque: { ouvrirPourVisiteur: async (t, code) => { bibliotheque.push(`${t} ${code}`); return null; } },
      telecharger: async (format, adresse) => {
        demandes.push(`${format} ${adresse}`);
        return telecharger ? telecharger(format, adresse) : { mime: 'image/png', octets: Buffer.from('0123456789') };
      },
    }, octetsMax);
    return { ouvrir, demandes, bibliotheque };
  };
  const lu = async (r: Awaited<ReturnType<ReturnType<typeof creerOuvreurDeFichiers>>>, debut: number, fin: number) =>
    (r === null || r === 'occupe' ? r : String(await r.lire({ debut, fin })));

  it('🔴 un fichier de la médiathèque se lit là, dans l’espace, jamais par un téléchargement', async () => {
    const m = monter();
    expect(await m.ouvrir(T, { type: 'video', adresse: `https://api.exemple.test/m/${'a'.repeat(26)}.mp4` })).toBeNull();
    expect(m).toMatchObject({ demandes: [], bibliotheque: [`${T} ${'a'.repeat(26)}`] });
  });

  it('une vidéo lue en plusieurs plages ne se télécharge qu’une fois, et de nouveau cinq minutes plus tard', async () => {
    const m = monter();
    const video: FichierDuSite = { type: 'video', adresse: 'https://cdn.exemple.test/a.mp4', nom: 'La gamme' };
    const [un, deux] = await Promise.all([m.ouvrir(T, video), m.ouvrir(T, video)]);
    expect([await lu(un, 0, 1), await lu(deux, 8, 9)]).toEqual(['01', '89']);
    expect(un).toMatchObject({ mime: 'image/png', nom: 'La gamme', taille: 10 });
    vi.advanceTimersByTime(4 * MINUTE);
    await m.ouvrir(T, video);
    expect(m.demandes).toEqual(['VIDEO https://cdn.exemple.test/a.mp4']);
    vi.advanceTimersByTime(MINUTE);
    await m.ouvrir(T, video);
    expect(m.demandes).toHaveLength(2);
    // L'espace voisin ne lit pas ce que celui-ci a téléchargé.
    await m.ouvrir(AUTRE, video);
    expect(m.demandes).toHaveLength(3);
  });

  it('🔴 quatre téléchargements à la fois : le cinquième est renvoyé à plus tard, et la place se rend, même après un échec', async () => {
    const finir: (() => void)[] = [];
    const m = monter((_format, adresse) => new Promise((ok, non) => {
      finir.push(() => (adresse.includes('/1.') ? non(new Error('coupé')) : ok({ refus: 'illisible' } as never)));
    }));
    const enCours = [1, 2, 3, 4].map((n) => m.ouvrir(T, image(n)).catch(() => 'levée'));
    expect(await m.ouvrir(T, image(5))).toBe('occupe');
    // Celui qu'on télécharge déjà n'en demande pas une de plus.
    const encore = m.ouvrir(T, image(2));
    for (const f of finir.splice(0)) f();
    expect(await Promise.all([...enCours, encore])).toEqual(['levée', null, null, null, null]);
    const suivant = m.ouvrir(T, image(5));
    finir[0]!();
    expect(await suivant).toBeNull();
    expect(m.demandes).toHaveLength(5);
  });

  it('🔴 la mémoire de la copie est bornée : le plus ancien part le premier', async () => {
    const m = monter(undefined, 25);
    for (const n of [1, 2, 3]) await m.ouvrir(T, image(n));
    await m.ouvrir(T, image(3));
    await m.ouvrir(T, image(2));
    expect(m.demandes).toHaveLength(3);
    await m.ouvrir(T, image(1));
    expect(m.demandes).toHaveLength(4);
  });
});

describe('la plage demandée', () => {
  it('les trois formes, bornées au fichier', () => {
    expect(plageDemandee('bytes=0-1', 100)).toEqual({ debut: 0, fin: 1 });
    expect(plageDemandee('bytes=40-', 100)).toEqual({ debut: 40, fin: 99 });
    expect(plageDemandee('bytes=40-4000', 100)).toEqual({ debut: 40, fin: 99 });
    expect(plageDemandee('bytes=-30', 100)).toEqual({ debut: 70, fin: 99 });
    expect(plageDemandee('bytes=-300', 100)).toEqual({ debut: 0, fin: 99 });
  });

  it('au-delà du fichier ou à l’envers : impossible ; absente, multiple ou illisible : le fichier entier', () => {
    for (const r of ['bytes=100-', 'bytes=100-200', 'bytes=5-2', 'bytes=-0']) expect(plageDemandee(r, 100), r).toBe('impossible');
    for (const r of [undefined, '', 'bytes=-', 'bytes=0-1,5-6', 'items=0-1', 'bytes=a-b']) expect(plageDemandee(r, 100), String(r)).toBeNull();
  });
});
