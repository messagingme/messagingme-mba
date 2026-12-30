import { describe, it, expect, vi } from 'vitest';
import { JUMELLES } from '../scripts/vitrine/anglais';
import { enteteTraduit } from '../scripts/vitrine/entete';
import { TRADUITES, dictionnairesDe, type CleTraduite } from '../scripts/vitrine/langues-traduites';
import { ecrireLangue, pageEnLangue, pagesDe } from '../scripts/vitrine/traduire';
import { ORIGINE_VITRINE, lire, pagesHtml } from './vitrine-lecture';

/**
 * CE QU'UNE LANGUE TRADUITE DU SITE DOIT TENIR (plan 2026-12-29-vitrine-neuf-langues.md). Un fichier de test par langue
 * l'appelle (`vitrine-portugais.test.ts`) : ils tournent côte à côte, et `vitrine-moteur.test.ts` exige que chacune ait le sien.
 *
 * Chaque page est égale à sa génération (une retouche à la main serait défaite), sans français resté, et toutes ses langues
 * se déclarent l'une l'autre : un hreflang à sens unique fait seulement perdre la page aux moteurs.
 */
export function verifierLangue(cle: CleTraduite): void {
  const langue = TRADUITES[cle];
  const { jumelles, nom } = langue;
  const pages = pagesDe(cle);
  const ENTREES = dictionnairesDe(cle);
  const fichier = (adresse: string) => `${adresse.slice(1)}index.html`;
  const traductions = pages.map((fr) => ({ fr, t: pageEnLangue(cle, lire(fichier(fr)), fr) }));
  const siennes = () => pagesHtml().filter((p) => p.startsWith(`${cle}/`));

  describe(`${nom} : chaque page est la traduction de sa jumelle`, () => {
    it('il y a bien des pages et des entrées, sinon ce test ne prouve rien', () => {
      expect(pages.length).toBeGreaterThanOrEqual(60);
      expect(ENTREES.length).toBeGreaterThan(2000);
    });

    for (const { fr, t } of traductions) {
      it(`${fr} -> ${jumelles[fr]}`, () => expect(t.html, 'npm run vitrine:langues').toBe(lire(fichier(jumelles[fr]!))));
      it(`${fr} : rien ne reste en français`, () => expect(t.restes).toEqual([]));
    }

    it('🔴 la commande écrit ce que ces tests comparent : sur un site à jour, elle ne réécrit aucune page et ne signale rien', () => {
      const dit = vi.spyOn(console, 'log').mockImplementation(() => {});
      const reecrites: string[] = [];
      ecrireLangue(cle, (f) => { reecrites.push(f); });
      const lignes = dit.mock.calls.map((c) => String(c[0]));
      dit.mockRestore();
      expect(reecrites).toEqual([]);
      expect(lignes).toEqual([`${cle} : ${pages.length} pages générées, 0 réécrites`]);
    });

    it('chaque entrée des dictionnaires sert sur au moins une page', () => {
      const servies = new Set<unknown>([...(enteteTraduit(cle)?.servies ?? []), ...traductions.flatMap(({ t }) => [...t.servies])]);
      expect(ENTREES.filter((e) => !servies.has(e)).map((e) => ('fr' in e ? e.fr : e.contexte))).toEqual([]);
    });

    it('aucun mot n’est collé au gras ou au lien voisin : le français « l’<b>avis », lui, se passe d’espace (2026-12-30)', () => {
      const colle = /\p{L}<(?:\/(?:strong|b|a|em)|(?:strong|b|a|em)(?: [^>]*)?)>\p{L}.{0,30}/u;
      for (const p of siennes()) expect(lire(p).replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/g, ' ').match(colle)?.[0], p).toBeUndefined();
    });

    it('garde de la garde : une phrase française ajoutée sans son entrée est vue', () => {
      const fr = '/chatbot-whatsapp/';
      const retouchee = lire(fichier(fr)).replace('</main>', '<p>Une phrase neuve pour vos clients.</p></main>');
      expect(pageEnLangue(cle, retouchee, fr).restes).toContain('Une phrase neuve pour vos clients.');
    });

    it('l’en-tête et le pied tirés des gabarits français n’en gardent pas un mot', () => expect(enteteTraduit(cle)?.restes ?? []).toEqual([]));

    it('le JSON-LD garde les types de schema.org de la française (« Question » ne se traduit pas)', () => {
      const types = (html: string): string[] => [...html.matchAll(/"@type":\s*"([^"]*)"/g)].map((m) => m[1]!).sort();
      for (const { fr } of traductions) expect(types(lire(fichier(jumelles[fr]!))), fr).toEqual(types(lire(fichier(fr))));
    });

    it('🔴 le JSON-LD que lit Google n’a plus de français : `restes` ne regarde pas les scripts (2026-12-28)', () => {
      const francais: string[] = [];
      let lues = 0;
      for (const sienne of Object.values(jumelles)) {
        for (const [, bloc] of lire(fichier(sienne)).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
          for (const [, texte] of bloc!.matchAll(/"(?:text|name|description|headline)":\s*"((?:[^"\\]|\\.)*)"/g)) {
            lues++;
            if (langue.francais.test((langue.voulu ?? []).reduce((t, cite) => t.split(cite).join(' '), texte!))) francais.push(`${sienne} : ${texte!.slice(0, 80)}`);
          }
        }
      }
      expect(lues).toBeGreaterThan(1000);
      expect(francais).toEqual([]);
    });

    it('toute page sous le préfixe de la langue est la jumelle d’une page française', () => {
      expect(new Set(siennes())).toEqual(new Set(Object.values(jumelles).map(fichier)));
    });
  });

  describe(`${nom} : toutes les langues d’une page se déclarent l’une l’autre`, () => {
    for (const [fr, sienne] of Object.entries(jumelles)) {
      const en = JUMELLES[fr]!;
      it(`${fr}, ${en} et ${sienne}`, () => {
        expect(en, 'une page traduite a sa jumelle anglaise').toBeDefined();
        const [hFr, hEn, hSienne] = [lire(fichier(fr)), lire(fichier(en)), lire(fichier(sienne))];
        expect(hSienne).toContain(`<html lang="${langue.lang}">`);
        expect(hSienne).toContain(`<link rel="canonical" href="${ORIGINE_VITRINE}${sienne}">`);
        expect(hSienne).toContain(`<meta property="og:locale" content="${langue.locale}">`);
        for (const html of [hFr, hEn, hSienne]) {
          expect(html).toContain(`<link rel="alternate" hreflang="fr" href="${ORIGINE_VITRINE}${fr}">`);
          expect(html).toContain(`<link rel="alternate" hreflang="en" href="${ORIGINE_VITRINE}${en}">`);
          expect(html).toContain(`<link rel="alternate" hreflang="${langue.hreflang}" href="${ORIGINE_VITRINE}${sienne}">`);
          expect(html).toContain(`<link rel="alternate" hreflang="x-default" href="${ORIGINE_VITRINE}${fr}">`);
        }
        // La planète (menu de bureau et burger) : la langue sur la française et l'anglaise, le français et l'anglais sur la sienne.
        for (const html of [hFr, hEn]) expect(html.match(new RegExp(`<a class="langue" href="${sienne}" hreflang="${langue.hreflang}"`, 'g'))).toHaveLength(2);
        expect(hSienne.match(new RegExp(`<a class="langue" href="${fr}" hreflang="fr"`, 'g'))).toHaveLength(2);
        expect(hSienne.match(new RegExp(`<a class="langue" href="${en}" hreflang="en"`, 'g'))).toHaveLength(2);
      });
    }

    it('une page qui n’y est pas traduite n’y mène pas', () => {
      const avecDrapeau = pagesHtml().filter((p) => /^(?!..\/)|^en\//.test(p) && lire(p).includes(`hreflang="${langue.hreflang}" lang="${langue.hreflang}"`));
      const attendues = Object.entries(jumelles).flatMap(([fr]) => [fichier(fr), fichier(JUMELLES[fr]!)]);
      expect(new Set(avecDrapeau)).toEqual(new Set(attendues));
    });
  });

  describe(`${nom} : ce qu’une page ouvre`, () => {
    it('elle ne mène à une page française que par un lien qui le dit (`hreflang="fr"`)', () => {
      for (const page of siennes()) {
        for (const [balise, c] of lire(page).matchAll(/<a\s[^>]*href="(\/[^"#?]*)[^"]*"[^>]*>/g)) {
          // La planète, dont chaque lien porte la langue où il mène, est tenue par le contrôle des jumelles.
          if (balise.startsWith('<a class="langue"')) continue;
          if (c!.startsWith(`/${cle}/`) || c!.startsWith('/en/') || /\.\w+$/.test(c!)) continue;
          expect(balise, `${page} -> ${c}`).toContain('hreflang="fr"');
        }
      }
    });

    it('elle ouvre la console dans sa langue', () => {
      for (const page of siennes()) {
        for (const [, l] of lire(page).matchAll(/href="(https:\/\/console\.messagingme\.app[^"]*)"/g)) {
          expect(new URL(l!.replace(/&amp;/g, '&')).searchParams.get('lang'), `${page} -> ${l}`).toBe(cle);
        }
      }
    });

    it('🔴 chaque formulaire dit sa langue à l’API, sinon le visiteur revient sur la page française', () => {
      const formulaires = siennes().flatMap((p) => [...lire(p).matchAll(/<form class="c-form"[^>]*>[\s\S]*?<\/form>/g)].map((m) => ({ p, h: m[0] })));
      expect(formulaires.length).toBeGreaterThanOrEqual(2);
      for (const { p, h } of formulaires) expect(h, p).toContain(`<input type="hidden" name="langue" value="${cle}">`);
    });

    it('elle n’offre jamais le PDF de la page française, et ses mots de recherche ne sont plus les français', () => {
      const lus = { pdf: 0, mots: 0 };
      const tous = (h: string, re: RegExp) => [...h.matchAll(re)].map((m) => m[1]!);
      for (const [fr, sienne] of Object.entries(jumelles)) {
        const [hFr, h] = [lire(fichier(fr)), lire(fichier(sienne))];
        const pdf = tous(h, /href="([^"]+\.pdf)[^"]*"/g);
        lus.pdf += pdf.length;
        for (const u of pdf) expect(hFr, sienne).not.toContain(u);
        const [motsFr, mots] = [hFr, h].map((x) => tous(x, /data-mots="([^"]+)"/g));
        lus.mots += mots!.length;
        expect(mots!.length, sienne).toBe(motsFr!.length);
        // Un nom propre peut rester le même : la page entière, non.
        if (mots!.length > 0) expect(mots!.filter((m, i) => m === motsFr![i]).length, sienne).toBeLessThan(mots!.length / 2);
      }
      expect(lus.pdf).toBeGreaterThan(0);
      expect(lus.mots).toBeGreaterThan(100);
    });
  });
}
