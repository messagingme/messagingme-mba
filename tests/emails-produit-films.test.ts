import { existsSync, openSync, readSync, closeSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOGUE, modeleDe, type ModeleEmail } from '../src/emails-produit/catalogue';
import { CLES_AIDE_CONNEXION } from '../src/emails-produit/aide-connexion';
import { CLE_APPAREIL, CLE_VOIE, dureeLisible, estUnTelephone, FILMS, SANS_APPLICATION, TELEPHONE, type FilmEmail } from '../src/emails-produit/films';
import { rendre, valeursExemple } from '../src/emails-produit/rendu';
import { texteDOrigine } from '../src/emails-produit/traductions';
import { LANGUES } from '../web/lib/partage/langues';

/** LES FILMS DES E-MAILS D'AIDE (2026-12-23) : le film du blocage, dans la langue, pour l'appareil, et qui existe vraiment. */
const RACINE = join(__dirname, '..');
const modeles = CATALOGUE as readonly ModeleEmail[];
const films = Object.entries(FILMS) as Array<[string, FilmEmail]>;

/** Le fichier du dépôt que sert une adresse : la vitrine publie `site/`, la console `web/public/`. */
function fichierDe(url: string): string {
  const u = new URL(url);
  if (u.host === 'app.messagingme.fr') return join(RACINE, 'site', u.pathname);
  if (u.host === 'console.messagingme.app') return join(RACINE, 'web', 'public', u.pathname);
  throw new Error(`adresse hors de nos sites : ${url}`);
}

/** La durée d'un MP4, lue dans sa boîte `mvhd` : le début du fichier suffit, nos films commencent par leur index (faststart). */
function secondesDuMp4(chemin: string): number {
  const f = openSync(chemin, 'r');
  const b = Buffer.alloc(Math.min(200_000, statSync(chemin).size));
  readSync(f, b, 0, b.length, 0);
  closeSync(f);
  const i = b.indexOf('mvhd');
  if (i < 0) throw new Error(`pas d’index au début de ${chemin}`);
  return b[i + 4] === 1 ? Number(b.readBigUInt64BE(i + 28)) / b.readUInt32BE(i + 24) : b.readUInt32BE(i + 20) / b.readUInt32BE(i + 16);
}

const rendu = (cle: string, l: (typeof LANGUES)[number], valeurs: Record<string, string> = {}) => {
  const m = modeleDe(cle)!;
  const { langue, texte } = texteDOrigine(m, l);
  return rendre(m, texte, { ...valeursExemple(m), espace: 'Atelier', ...valeurs }, langue);
};

describe('les films cités', () => {
  it.each(films)('🔴 %s : la vidéo et son affiche JPG sont au dépôt, dans les deux langues, à la durée annoncée', (_cle, f) => {
    for (const l of ['fr', 'en'] as const) {
      expect(existsSync(fichierDe(f.video[l])), f.video[l]).toBe(true);
      expect(Math.abs(secondesDuMp4(fichierDe(f.video[l])) - f.secondes), f.video[l]).toBeLessThan(1.5);
      // Gmail retire les images autres que JPG et PNG : les deux premiers octets disent le vrai format.
      expect(readFileSync(fichierDe(f.affiche[l])).subarray(0, 2).toString('hex'), f.affiche[l]).toBe('ffd8');
    }
    expect(f.video.fr).not.toBe(f.video.en);
  });

  it('la durée, sans virgule ni zéro de trop', () => {
    expect([44, 60, 72, 108, 65].map(dureeLisible)).toEqual(['44 s', '1 min', '1 min 12', '1 min 48', '1 min 05']);
  });
});

describe('quel film pour quel blocage', () => {
  it('🔴 chacun des cinq e-mails d’aide porte le sien, avec sa version pour téléphone', () => {
    expect(CLES_AIDE_CONNEXION.map((c) => modeleDe(c)?.film?.ordinateur)).toEqual([FILMS.parcours, FILMS.parcours, FILMS.code, FILMS.compte, FILMS.parcours]);
    for (const c of CLES_AIDE_CONNEXION) expect(modeleDe(c)?.film?.telephone, c).toBe(FILMS.telephone);
    expect(modeleDe('coexistence_coupee')?.film?.ordinateur).toBe(FILMS.parcours);
    expect(modeleDe('bienvenue')?.film).toEqual({ ordinateur: FILMS.demarrer });
  });

  it('🔴 numéro fourni ou relié par l’API : jamais un film de l’application gardée, sur aucun appareil', () => {
    const APPLICATION = [FILMS.parcours, FILMS.code, FILMS.telephone].flatMap((f) => [f.video.fr, f.affiche.fr]);
    for (const appareil of [TELEPHONE, '']) for (const c of CLES_AIDE_CONNEXION) {
      const r = rendu(c, 'fr', { [CLE_APPAREIL]: appareil, [CLE_VOIE]: SANS_APPLICATION });
      for (const url of APPLICATION) expect(`${r.html}${r.text}`, `${c} ${appareil}`).not.toContain(url);
      // Choisir ou créer son compte Meta est le même geste sur tous les chemins.
      expect(r.text.includes(FILMS.compte.video.fr), c).toBe(c === 'aide_connexion_compte');
      expect(r.html.includes('Film du geste'), c).toBe(c === 'aide_connexion_compte');
    }
  });

  it('🔴 la relance, envoyée sans connaître le chemin, dit à qui son film s’adresse', () => {
    expect(rendu('relance_numero', 'fr').text).toContain(`Vous gardez votre application WhatsApp Business ? Voir la vidéo (1 min 48) : ${FILMS.parcours.video.fr}`);
    expect(rendu('aide_connexion', 'fr').text).toContain('\n\nVoir la vidéo (1 min 48)');
  });

  it('🔴 le film de l’appareil d’abord, l’autre en dessous ; appareil inconnu, l’ordinateur', () => {
    const { ordinateur: o, telephone: t } = { ordinateur: FILMS.code, telephone: FILMS.telephone };
    const inconnu = rendu('aide_connexion_code', 'fr');
    const tel = rendu('aide_connexion_code', 'fr', { [CLE_APPAREIL]: TELEPHONE });
    expect(inconnu.html).toContain(`src="${o.affiche.fr}"`);
    expect(inconnu.html).not.toContain(t.affiche.fr);
    expect(tel.html).toContain(`src="${t.affiche.fr}"`);
    for (const r of [inconnu, tel]) for (const f of [o, t]) {
      expect(r.html).toContain(`href="${f.video.fr}"`);
      expect(r.text).toContain(f.video.fr);
    }
    expect(inconnu.html.indexOf(o.video.fr)).toBeLessThan(inconnu.html.indexOf(t.video.fr));
    expect(tel.html.indexOf(t.video.fr)).toBeLessThan(tel.html.indexOf(o.video.fr));
    // Le film montre le geste, puis le bouton y mène.
    expect(inconnu.html.indexOf(o.video.fr)).toBeLessThan(inconnu.html.indexOf('Reprendre la connexion</a>'));
  });

  it('🔴 dans chaque langue : le film anglais hors du français, et l’e-mail le dit', () => {
    for (const l of LANGUES) for (const m of modeles.filter((x) => x.film)) {
      const r = rendu(m.cle, l);
      expect(r.text, `${m.cle} ${l}`).toContain(m.film!.ordinateur.video[l === 'fr' ? 'fr' : 'en']);
      expect(`${r.html}${r.text}`, `${m.cle} ${l}`).not.toMatch(/\{duree\}|undefined/);
    }
    expect(rendu('aide_connexion', 'es').text).toContain('Ver el vídeo (en inglés, 1 min 48)');
  });

  it('un e-mail sans film n’en montre aucun', () => {
    const m = modeles.find((x) => !x.film)!;
    expect(rendu(m.cle, 'fr').html).not.toContain('Film du geste');
  });
});

describe('le dernier bouton de Meta', () => {
  it('🔴 se nomme, jamais par sa couleur : le bouton bleu est parfois celui qui ajoute une carte', () => {
    for (const l of LANGUES) {
      for (const c of CLES_AIDE_CONNEXION) expect(rendu(c, l).text, `${c} ${l}`).not.toMatch(/bouton bleu|blue button|botón azul|botão azul|blauen Button|pulsante blu|mavi düğme|tombol biru|الزر الأزرق/i);
      for (const c of ['aide_connexion_perdue', 'aide_connexion_code']) expect(rendu(c, l).text, `${c} ${l}`).toContain('Continue to feature setup');
    }
  });
});

describe('l’appareil', () => {
  it('🔴 un Android en « version ordinateur » s’annonce Linux : c’est un téléphone ; un iPad affiche le code, il suit l’ordinateur', () => {
    const oui = [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36',
    ];
    const non = [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.5 Safari/605.1.15',
      'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36', '', null, undefined,
    ];
    expect(oui.map(estUnTelephone)).toEqual(oui.map(() => true));
    expect(non.map(estUnTelephone)).toEqual(non.map(() => false));
  });
});
