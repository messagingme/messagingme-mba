import { describe, it, expect } from 'vitest';
import { contrasteSurBlanc, saisieMarque, sousDomaineDe } from '../src/agences/marque';
import { PgMarquesStore } from '../src/agences/marque.pg';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';

/** LA MARQUE D'UNE ADRESSE D'AGENCE (0377), par la route publique. La base : `tests/integration/marque-agence.integration.test.ts`. */
const LOGO = { bytes: Buffer.from([0x89, 0x50]), mime: 'image/png' as const };
const CODE = 'a'.repeat(32);
const PAUL = { agenceId: 'g1', nom: 'Agence Paul', couleur: '#0066aa', emailSupport: 'aide@paul.test', sousDomaine: 'paul', domainePropre: 'app.paul.fr', logo: `/marque/logo/${CODE}.png`, icone: null, accueil: 'Bienvenue', menuFonce: true, lienAide: null };

function monter(domaineAgences = 'agences.exemple') {
  const lus: string[] = [];
  return {
    lus,
    server: buildServer({
      queue: new FakeQueue(),
      marquePublique: {
        domaineAgences, estDomainePropre: async () => false,
        marques: {
          duSousDomaine: async (s) => { lus.push(s); return s === 'paul' ? PAUL : null; },
          duDomainePropre: async (h) => { lus.push(h); return h === 'app.paul.fr' ? PAUL : null; },
          logo: async (c) => (c === CODE ? LOGO : null),
        },
      },
    }),
  };
}

describe('la marque d’une adresse d’agence', () => {
  it('🔴 rend la marque validée, sans l’identifiant de l’agence ; toute autre adresse rend la même réponse vide', async () => {
    const m = monter();
    const lire = async (q: string) => (await m.server.inject({ method: 'GET', url: `/marque${q}` }));
    expect((await lire('?hote=Paul.agences.exemple')).json()).toEqual({
      marque: { nom: 'Agence Paul', couleur: '#0066aa', emailSupport: 'aide@paul.test', logo: `/marque/logo/${CODE}.png`, icone: null, accueil: 'Bienvenue', menuFonce: true, lienAide: null, domainePropre: 'app.paul.fr' },
    });
    expect((await lire('?hote=App.paul.fr')).body).toBe((await lire('?hote=paul.agences.exemple')).body);
    const vides = new Set<string>();
    for (const q of ['', '?hote=', '?hote=marie.agences.exemple', '?hote=paul.autre.exemple', '?hote=agences.exemple', '?hote=x.paul.agences.exemple', '?hote=a&hote=b']) {
      const res = await lire(q);
      expect(res.statusCode, q).toBe(200);
      vides.add(res.body);
    }
    expect([...vides]).toEqual(['{"marque":null}']);
    await m.server.close();
  });

  it('sans domaine d’agences, aucune adresse n’en est une et la base n’est pas lue', async () => {
    const m = monter('');
    expect((await m.server.inject({ method: 'GET', url: '/marque?hote=paul.' })).json()).toEqual({ marque: null });
    expect(m.lus).toEqual([]);
    await m.server.close();
  });

  it('sert un logo validé sous le type de ses octets, sans laisser le navigateur en deviner un autre ; le reste est introuvable', async () => {
    const m = monter();
    const res = await m.server.inject({ method: 'GET', url: `/marque/logo/${CODE}.png` });
    expect(res.statusCode).toBe(200);
    expect(res.headers).toMatchObject({ 'content-type': 'image/png', 'x-content-type-options': 'nosniff' });
    for (const f of [`${'b'.repeat(32)}.png`, `${CODE}.svg`, CODE, 'x.png']) expect((await m.server.inject({ method: 'GET', url: `/marque/logo/${f}` })).statusCode, f).toBe(404);
    await m.server.close();
  });

  it('le contraste est celui du WCAG, et un sous-domaine ne se lit que sous le domaine des agences', () => {
    expect(contrasteSurBlanc('#ffffff')).toBeCloseTo(1, 5);
    expect(contrasteSurBlanc('#000000')).toBeCloseTo(21, 5);
    expect(contrasteSurBlanc('#777777')).toBeCloseTo(4.48, 2);
    expect(sousDomaineDe('paul.agences.exemple', 'agences.exemple')).toBe('paul');
    expect(sousDomaineDe('paulagences.exemple', 'agences.exemple')).toBeNull();
  });

  it('🔴 une agence ne prend pas `reponses` pour adresse de console : les réponses par e-mail de ses marchands y arrivent', () => {
    const base = { nom: 'Agence Paul', couleur: '#0066aa', emailSupport: 'aide@paul.test' };
    expect(saisieMarque.safeParse({ ...base, sousDomaine: 'reponses' }).success).toBe(false);
    expect(saisieMarque.safeParse({ ...base, sousDomaine: 'paul' }).success).toBe(true);
  });

  it('🔴 le mot de l’invitation ne porte aucun lien, le lien d’aide est une adresse https, et un texte vide n’en est pas un', () => {
    const base = { nom: 'Agence Paul', couleur: '#0066aa', emailSupport: 'aide@paul.test', sousDomaine: 'paul' };
    const lire = (plus: object) => saisieMarque.safeParse({ ...base, ...plus });
    expect(lire({}).data).toMatchObject({ accueil: null, invitation: null, menuFonce: false, lienAide: null });
    expect(lire({ accueil: '  ', invitation: 'Bonjour,\nvotre espace est prêt. À demain !', lienAide: 'https://wa.me/33600000000' }).data)
      .toMatchObject({ accueil: null, invitation: 'Bonjour,\nvotre espace est prêt. À demain !', lienAide: 'https://wa.me/33600000000' });
    for (const invitation of ['Cliquez sur https://hostile.test', 'Voyez www.hostile.test', 'Allez sur hostile.test/x', 'Validez sur connexion-espace.com', 'connexion-espace.com?id=1',
      'connexion-espace.com:8443/x', 'Écrivez à aide@pirate.com', 'Voyez éspace-été.fr', 'Voyez hostile。com', 'x\u200b', '\u202Emoc.elitsoh']) expect(lire({ invitation }).success, invitation).toBe(false);
    for (const lienAide of ['http://paul.test', 'javascript:alert(1)', 'paul.test', 'https://']) expect(lire({ lienAide }).success, lienAide).toBe(false);
    for (const nom of ['paul.fr', 'Pa\u200bul', 'Agence\nPaul']) expect(lire({ nom }).success, nom).toBe(false);
    for (const nom of ['Agence J. Paul', 'Paul & Fils 2.0', 'L’Été']) expect(lire({ nom }).success, nom).toBe(true);
    // Le nom signe les e-mails de notre domaine : ni une autre marque sous un déguisement, ni un lien court, ni un numéro.
    const refus = (champs: Record<string, unknown>) => lire(champs).error?.issues[0]?.message;
    for (const nom of ['Meta Business', 'Whats\u0410pp Business', 'What’s App', 'Faceb00k Ads']) expect(refus({ nom }), nom).toBe('Ce nom est celui d’une autre marque : prenez celui de votre agence.');
    expect(refus({ nom: 'P\u0430ul Conseil' })).toBe('Le nom affiché mêle deux alphabets dans un même mot : écrivez chaque mot dans un seul.');
    for (const nom of ['t.me/paul', 'Paul x.com/paul']) expect(refus({ nom }), nom).toBe('Le nom affiché ne porte pas d’adresse de site : écrivez « Paul », pas « paul.fr ».');
    expect(refus({ nom: 'Paul 06 12 34 56 78' })).toBe('Le nom affiché ne porte pas de numéro de téléphone.');
    for (const nom of ['Metaverse Studio', 'Agence Москва', 'Paul 2019-2026']) expect(lire({ nom }).success, nom).toBe(true);
    // L'adresse suit la même règle : « meta » en mot entier se refuse, un mot qui le contient passe.
    for (const sousDomaine of ['meta-business', 'whats-app-paris', 'faceb00k']) expect(lire({ sousDomaine }).success, sousDomaine).toBe(false);
    expect(lire({ sousDomaine: 'metaverse' }).success).toBe(true);
    // Le mot de l'invitation garde son numéro de téléphone (une agence y laisse le sien), jamais un lien, même court.
    expect(lire({ invitation: 'Appelez-moi au 06 12 34 56 78.' }).success).toBe(true);
    expect(lire({ invitation: 'Écrivez-moi sur t.me/paul' }).success).toBe(false);
    for (const accueil of ['<b>x</b>', 'x'.repeat(161)]) expect(lire({ accueil }).success).toBe(false);
  });

  it('🔴 les marques servies se lisent une fois par demi-minute, et une lecture ratée n’est pas gardée', async () => {
    let t = 0; let appels = 0; let panne = true;
    const pool = { query: async () => { appels += 1; if (panne) throw new Error('base'); return { rows: [] }; } };
    const store = new PgMarquesStore(pool as never, () => t);
    await expect(store.duSousDomaine('paul')).rejects.toThrow('base');
    panne = false;
    await store.duSousDomaine('paul');
    await store.duSousDomaine('marie');
    expect(appels).toBe(2);
    t = 30_000;
    await store.duSousDomaine('paul');
    expect(appels).toBe(3);
  });
});
