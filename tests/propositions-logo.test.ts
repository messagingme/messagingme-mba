import { describe, it, expect } from 'vitest';
import { chercherLogo, typeLogo } from '../src/propositions/logo';
import { LOGO_MAX } from '../web/lib/partage/proposition';

/**
 * LE LOGO TROUVÉ SUR LE SITE D'UNE ENTREPRISE. Le site n'est pas à nous : ni son statut, ni le type qu'il annonce, ni ce que
 * sa page désigne ne se croient. Aucun réseau ici : le site et la résolution des noms sont injectés.
 */
const png = (marque: string) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(marque)]);
const SVG = '<?xml version="1.0"?>\n<!-- logo -->\n<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>';
const ACCUEIL = 'https://www.exemple.fr/';

/** Ce que répond chaque adresse. Les autres rendent une page en 200, comme le font bien des sites. */
function site(pages: Record<string, string | Buffer | (() => Response)>) {
  const demandees: string[] = [];
  const fetchImpl = (async (entree: unknown) => {
    demandees.push(String(entree));
    const r = pages[String(entree)] ?? '<html><body>Page introuvable</body></html>';
    return typeof r === 'function' ? r() : new Response(new Uint8Array(Buffer.from(r)), { headers: { 'content-type': 'text/html' } });
  }) as unknown as typeof fetch;
  const chercher = async (adresse = ACCUEIL) => {
    const logo = await chercherLogo(adresse, AbortSignal.timeout(20_000), { fetchImpl, verifierResolution: async () => ({ ok: true }) });
    return logo && { type: logo.type, marque: logo.octets.subarray(8).toString() };
  };
  return { demandees, chercher };
}

describe('le logo d’une entreprise, depuis son site', () => {
  const page = (...balises: string[]) => `<html><head>${balises.join('\n')}</head><body></body></html>`;
  const POMMES = ['<link rel="apple-touch-icon" sizes="120x120" href="/p120.png">', '<link href="/p180.png?a=1&amp;b=2" sizes=180x180 rel="apple-touch-icon-precomposed">'];
  const ICONES = ['<link rel="shortcut icon" href="/petite.png" sizes="16x16">', "<link rel='icon' type='image/svg+xml' href='/icone.svg'>"];
  const PARTAGE = '<meta property="og:image" content="https://cdn.exemple.fr/partage.png">';
  const images = {
    [`${ACCUEIL}p120.png`]: png('p120'), [`${ACCUEIL}p180.png?a=1&b=2`]: png('p180'), [`${ACCUEIL}petite.png`]: png('petite'),
    [`${ACCUEIL}icone.svg`]: SVG, 'https://cdn.exemple.fr/partage.png': png('partage'),
  };

  it('l’icône Apple d’abord, la plus grande ; sinon l’icône du site, dessin vectoriel en tête ; sinon l’image de partage', async () => {
    expect(await site({ ...images, [ACCUEIL]: page(PARTAGE, ...ICONES, ...POMMES) }).chercher()).toMatchObject({ marque: 'p180' });
    expect(await site({ ...images, [ACCUEIL]: page(PARTAGE, ...ICONES) }).chercher()).toMatchObject({ type: 'image/svg+xml' });
    expect(await site({ ...images, [ACCUEIL]: page(PARTAGE) }).chercher()).toMatchObject({ marque: 'partage' });
  });

  it('une page qui ne déclare rien, ou qui refuse les programmes : les adresses habituelles sont essayées', async () => {
    const habituelle = { [`${ACCUEIL}apple-touch-icon.png`]: png('habituelle') };
    expect(await site({ [ACCUEIL]: page(), ...habituelle }).chercher()).toMatchObject({ marque: 'habituelle' });
    // Devant une petite icône et l'image de partage, derrière un dessin vectoriel : la plus nette à la taille où on la montre.
    expect(await site({ ...images, ...habituelle, [ACCUEIL]: page(ICONES[0]!, PARTAGE) }).chercher()).toMatchObject({ marque: 'habituelle' });
    expect(await site({ ...images, ...habituelle, [ACCUEIL]: page(...ICONES) }).chercher()).toMatchObject({ type: 'image/svg+xml' });
    expect(await site({ [ACCUEIL]: () => new Response('non', { status: 403 }), [`${ACCUEIL}favicon.ico`]: Buffer.from([0, 0, 1, 0, 1, 0, 16, 16, 65]) }).chercher())
      .toMatchObject({ type: 'image/x-icon' });
  });

  it('une page d’accueil rendue en erreur ne dit rien du site : l’icône d’une page de blocage n’est pas son logo', async () => {
    const blocage = () => new Response(page('<link rel="icon" href="/blocage.png">'), { status: 503, headers: { 'content-type': 'text/html' } });
    expect(await site({ [ACCUEIL]: blocage, [`${ACCUEIL}blocage.png`]: png('blocage'), [`${ACCUEIL}favicon.ico`]: png('habituelle') }).chercher()).toMatchObject({ marque: 'habituelle' });
  });

  it('une adresse relative se lit depuis la page finale, après redirection, ou depuis sa base', async () => {
    const redirige = { [ACCUEIL]: () => new Response(null, { status: 301, headers: { location: 'https://exemple.com/fr/' } }) };
    const lien = '<link rel="icon" href="logo.png">';
    expect(await site({ ...redirige, 'https://exemple.com/fr/': page(lien), 'https://exemple.com/fr/logo.png': png('fr') }).chercher()).toMatchObject({ marque: 'fr' });
    expect(await site({ [ACCUEIL]: page('<base href="https://cdn.exemple.fr/x/">', lien), 'https://cdn.exemple.fr/x/logo.png': png('base') }).chercher()).toMatchObject({ marque: 'base' });
  });

  it('🔴 une page d’erreur rendue en 200 n’est pas un logo, et une image trop lourde ou absente laisse sa place à la suivante', async () => {
    const seul = site({ [ACCUEIL]: page(...POMMES, ...ICONES) });
    expect(await seul.chercher()).toBeNull();
    expect(await site({ ...images, [ACCUEIL]: page(...POMMES), [`${ACCUEIL}p180.png?a=1&b=2`]: Buffer.concat([png('x'), Buffer.alloc(LOGO_MAX)]) }).chercher()).toMatchObject({ marque: 'p120' });
    expect(await site({ ...images, [ACCUEIL]: page(...POMMES), [`${ACCUEIL}p180.png?a=1&b=2`]: () => new Response(new Uint8Array(png('image absente')), { status: 404 }) }).chercher()).toMatchObject({ marque: 'p120' });
  });

  it('🔴 rien ne se demande à l’intérieur de notre réseau, que la page le désigne ou y renvoie', async () => {
    const s = site({
      [ACCUEIL]: page('<link rel="apple-touch-icon" href="http://169.254.169.254/x.png">', '<link rel="icon" href="/renvoi.png">', '<link rel="icon" href="data:image/png;base64,AAAA">'),
      [`${ACCUEIL}renvoi.png`]: () => new Response(null, { status: 302, headers: { location: 'http://10.0.0.5/x.png' } }),
    });
    expect(await s.chercher()).toBeNull();
    expect(s.demandees.filter((u) => !u.startsWith(ACCUEIL))).toEqual([]);
  });

  it('un site injoignable ne donne rien, sans erreur ni insistance', async () => {
    const s = site({ [ACCUEIL]: () => { throw new TypeError('fetch failed'); } });
    expect(await s.chercher()).toBeNull();
    expect(s.demandees).toEqual([ACCUEIL]);
  });

  it('🔴 une page piégée ne fige pas le serveur, et ne le fait pas demander cent images', async () => {
    const debut = Date.now();
    expect(await site({ [ACCUEIL]: '<link '.repeat(300_000) }).chercher()).toBeNull();
    expect(await site({ [ACCUEIL]: `<link ${'a'.repeat(1_900_000)}>` }).chercher()).toBeNull();
    expect(await site({ [ACCUEIL]: `<link ${'a'.repeat(1_990)}>`.repeat(990) }).chercher()).toBeNull();
    expect(Date.now() - debut).toBeLessThan(5_000);
    const s = site({ [ACCUEIL]: page(...Array.from({ length: 100 }, (_, i) => `<link rel="icon" href="/i${i}.png">`)) });
    expect(await s.chercher()).toBeNull();
    expect(s.demandees.length).toBeLessThanOrEqual(9);
  });
});

it('le type d’une image se lit dans ses octets', () => {
  const type = (x: string | number[]) => typeLogo(Buffer.from(x as string));
  expect(typeLogo(png(''))).toBe('image/png');
  expect(type([0xff, 0xd8, 0xff, 0xe0])).toBe('image/jpeg');
  expect(type('GIF89a')).toBe('image/gif');
  expect(type('RIFF0000WEBPVP8 ')).toBe('image/webp');
  expect(type(SVG)).toBe('image/svg+xml');
  expect(type('\ufeff<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x">\n<svg viewBox="0 0 1 1">')).toBe('image/svg+xml');
  for (const autre of ['', '<!DOCTYPE html><html><body><svg></svg></body></html>', '%PDF-1.7', 'RIFF0000WAVE']) expect(type(autre), autre).toBeNull();
});
