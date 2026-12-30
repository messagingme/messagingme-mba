import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  ADRESSES_AIDE_CONNEXION, AIDE_DEPANNAGE, AIDE_GUIDE, AIDE_NUMERO_FOURNI, AIDE_PAYER_META, VITRINE_AIDE, enFrancais,
} from '../web/lib/partage/aide-connexion';
import { GUIDE_NUMERO, pagesDuCentre } from '../scripts/vitrine/aide-pages';
import { DEPANNAGE } from '../scripts/vitrine/depannage-textes';
import { PAGES_SOURCES } from '../scripts/vitrine/aide-sources-textes';
import { dossierDuCsm } from '../scripts/plugin/generer';

/**
 * LES PAGES D'AIDE QUE CLAUDE DONNE PENDANT LA CONNEXION EXISTENT (aide à la connexion, lot 1). Une adresse citée par un
 * outil MCP part dans une conversation et ne se rattrape pas : une fiche renommée la ferait tomber en 404 sans autre bruit.
 */
const RACINE = resolve(__dirname, '..');
const SITE = join(RACINE, 'site');

describe('les pages d’aide citées pendant la connexion du numéro', () => {
  it('il y en a, sinon ce test ne prouve rien', () => {
    expect(ADRESSES_AIDE_CONNEXION.length).toBeGreaterThan(0);
  });

  const plan = readFileSync(join(SITE, 'sitemap.xml'), 'utf8');
  for (const adresse of ADRESSES_AIDE_CONNEXION) {
    it(adresse, () => {
      expect(adresse.startsWith(`${VITRINE_AIDE}/`)).toBe(true);
      const chemin = new URL(adresse).pathname;
      expect(chemin.endsWith('/')).toBe(true);
      expect(existsSync(join(SITE, chemin, 'index.html')), `site${chemin}index.html`).toBe(true);
      expect(plan).toContain(`<loc>${adresse}</loc>`);
    });
  }

  /**
   * CHACUNE EST LA PAGE QU'ELLE NOMME (lot 4b), lue dans le registre de la vitrine : une page qui existe ne suffit pas,
   * « Pourquoi un moyen de paiement ? » qui mènerait encore à la fenêtre de 24 heures passerait le contrôle ci-dessus.
   */
  it('🔴 le guide, le dépannage, « Payer Meta » et le numéro fourni sont les pages du registre de la vitrine', () => {
    const payerMeta = PAGES_SOURCES.find((p) => p.cle === 'payer-meta')!;
    const numeroFourni = pagesDuCentre().find((p) => p.cle === 'numero-fourni-par-messaging-me')!;
    for (const langue of ['fr', 'en'] as const) {
      expect(AIDE_NUMERO_FOURNI[langue], langue).toBe(`${VITRINE_AIDE}${numeroFourni[langue].adresse}`);
      expect(AIDE_GUIDE[langue], langue).toBe(`${VITRINE_AIDE}${GUIDE_NUMERO[langue]}`);
      expect(AIDE_DEPANNAGE[langue], langue).toBe(`${VITRINE_AIDE}${DEPANNAGE.adresse[langue]}`);
      expect(AIDE_PAYER_META[langue], langue).toBe(`${VITRINE_AIDE}${payerMeta.adresse[langue]}`);
    }
  });

  /**
   * ET AUCUNE N'EST TAPÉE À LA MAIN (lot 4b) : le serveur MCP les importe de la constante, la skill les nomme par les
   * champs `aide` de `get_setup_state`. Une copie tapée échapperait au contrôle ci-dessus, et une skill déjà publiée la
   * garderait après le renommage de sa page.
   */
  it('🔴 aucune adresse du centre d’aide n’est tapée à la main dans le plugin ni dans le serveur MCP', () => {
    const lister = (dossier: string, extension: RegExp): string[] =>
      readdirSync(join(RACINE, dossier), { recursive: true, encoding: 'utf8' })
        .filter((f) => extension.test(f)).map((f) => join(RACINE, dossier, f));
    // Sauf la compétence du CSM : générée depuis le catalogue, elle n'est pas tapée, et le cas suivant tient ses adresses.
    const fichiers = [...lister('plugin', /\.(md|json)$/), ...lister(join('src', 'mcp'), /\.ts$/)]
      .filter((f) => !f.startsWith(join(RACINE, 'plugin', 'skills', 'accompagner')));
    expect(fichiers.length).toBeGreaterThan(10);
    // Avec ou sans barre finale : « …/aide » est l'accueil du centre, tapé lui aussi (jaune 1 de la relecture du lot). Un
    // chemin du dépôt n'en est pas une : la marque d'une skill générée nomme sa source, `src/aide/faq.ts` (parité, lot 2).
    const tapees = fichiers.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/(?<!src)\/(?:aide|en\/help)(?![a-z0-9-])[^\s)'"`]*/g)]
      .map((m) => `${f.slice(RACINE.length + 1)} : ${m[0]}`));
    expect(tapees).toEqual([]);
    // Le contrôle voit toujours une adresse tapée, et laisse passer la source d'une skill.
    const vues = (t: string) => [...t.matchAll(/(?<!src)\/(?:aide|en\/help)(?![a-z0-9-])[^\s)'"`]*/g)].map((m) => m[0]);
    expect(vues('voir https://app.messagingme.fr/aide/connecter-mon-numero-whatsapp/')).toEqual(['/aide/connecter-mon-numero-whatsapp/']);
    expect(vues('from src/aide/faq.ts in the repository')).toEqual([]);
  });

  /**
   * LA COMPÉTENCE DU CSM (livraison 9 du lot 2) cite la fiche d'aide de chaque niveau par son adresse, que le catalogue
   * dérive de `VITRINE_AIDE` : elle n'est pas tapée. Chacune doit être une page du centre, au plan du site : une fiche
   * renommée rend ce cas rouge avant la publication suivante (ses anciennes adresses redirigent, `site/vercel.json`).
   */
  it('🔴 chaque adresse d’aide de la compétence du CSM est une page du centre, au plan du site', () => {
    const adresses = new Set(dossierDuCsm().flatMap((f) =>
      [...f.contenu.matchAll(/https:\/\/[^\s)'"`<>]*\/(?:aide|en\/help)(?:\/[^\s)'"`<>]*)?/g)].map((m) => m[0].replace(/[.,;:]+$/, ''))));
    expect(adresses.size).toBeGreaterThan(0);
    for (const a of adresses) {
      expect(a.startsWith(`${VITRINE_AIDE}/`) || a.startsWith(VITRINE_AIDE.replace('/aide', '/en/help')), a).toBe(true);
      const chemin = new URL(a).pathname;
      expect(existsSync(join(SITE, chemin, 'index.html')), a).toBe(true);
      expect(plan, a).toContain(`<loc>${a}</loc>`);
    }
  });
});

describe('un lien pour quelqu’un qui lit le français', () => {
  it.each([
    [`${VITRINE_AIDE}/aide/x/`, `${VITRINE_AIDE}/aide/x/?langue=fr`],
    [`${VITRINE_AIDE}/tarifs/?a=1#solo`, `${VITRINE_AIDE}/tarifs/?a=1&langue=fr#solo`],
    [`${VITRINE_AIDE}/en/help/x/`, `${VITRINE_AIDE}/en/help/x/`],
    [`${VITRINE_AIDE}/films/x.mp4`, `${VITRINE_AIDE}/films/x.mp4`],
    ['https://console.messagingme.app/offre', 'https://console.messagingme.app/offre'],
    [`${VITRINE_AIDE}.example/aide/x/`, `${VITRINE_AIDE}.example/aide/x/`],
  ])('%s -> %s', (lien, attendu) => expect(enFrancais(lien)).toBe(attendu));
});
