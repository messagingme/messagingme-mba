import { test, expect, type Page } from './aide/test';
import { monterOpsPlein } from './aide/ops-plein';

/**
 * `/ops` AU TÉLÉPHONE (demande de Julien du 2026-12-27 : « c'est pas lisible, notamment l'onglet Capacité qui dépasse du
 * cadre quand tu dézoomes, même chose pour l'onglet Réglages. Il faut aussi garder la head bar sticky »).
 *
 * 🔴 CE QUE « DÉPASSER DU CADRE » VEUT DIRE. Un seul élément plus large que l'écran élargit la PAGE entière : le
 * téléphone laisse alors dézoomer jusqu'à cette largeur, et tout le reste, resté à la largeur de l'écran, paraît tassé à
 * gauche d'un vide. Un tableau large n'est pas une faute s'il défile DANS son cadre ; la faute est de pousser le document.
 * La règle tenue ici, onglet par onglet, sur une console PLEINE (`aide/ops-plein.ts` : un écran vide ne déborde jamais) :
 * la page n'est jamais plus large que l'écran, et le test nomme l'élément qui la pousse.
 */
/** Un iPhone courant, et le plus étroit des téléphones Android encore répandus : ce qui tient à 360 tient partout. */
const TELEPHONES = [{ nom: 'un iPhone (390 px)', largeur: 390 }, { nom: 'un petit Android (360 px)', largeur: 360 }] as const;
const ONGLETS = ['sante', 'capacite', 'clients', 'agences', 'activation', 'connexions', 'credits', 'devis', 'reglages', 'dupliquer', 'villes'] as const;

/**
 * Les éléments qui poussent la page : leur bord droit passe l'écran sans qu'aucun ancêtre ne les contienne (un cadre qui
 * défile ou qui coupe). Seuls les plus hauts sont rendus : leurs descendants débordent à cause d'eux.
 */
async function quiDeborde(page: Page): Promise<{ largeurPage: number; largeurEcran: number; fautifs: string[] }> {
  return page.evaluate(() => {
    const ecran = document.documentElement.clientWidth;
    const contenu = (el: Element): boolean => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true;
      }
      return false;
    };
    const depasse = (el: Element): boolean => el.getBoundingClientRect().right > ecran + 1 && !contenu(el);
    const fautifs = [...document.body.querySelectorAll('*')]
      .filter((el) => depasse(el) && !(el.parentElement && el.parentElement !== document.body && depasse(el.parentElement)))
      .map((el) => {
        const r = el.getBoundingClientRect();
        const repere = el.getAttribute('data-testid') ?? el.closest('[data-testid]')?.getAttribute('data-testid') ?? '';
        return `<${el.tagName.toLowerCase()}${repere ? ` ${repere}` : ''}> ${Math.round(r.width)} px, bord droit à ${Math.round(r.right)} : ${(el.className?.toString() ?? '').slice(0, 90)} | ${(el.textContent ?? '').trim().slice(0, 50)}`;
      });
    return { largeurPage: document.documentElement.scrollWidth, largeurEcran: ecran, fautifs };
  });
}

async function ouvrir(page: Page, onglet: string): Promise<void> {
  await monterOpsPlein(page);
  await page.goto(`/ops?tab=${onglet}`);
  await expect(page.getByTestId(`mba-tab-${onglet}`)).toHaveAttribute('aria-selected', 'true');
  await page.waitForLoadState('networkidle');
}

for (const telephone of TELEPHONES) {
  test.describe(`Ops sur ${telephone.nom}`, () => {
    test.use({ viewport: { width: telephone.largeur, height: 780 }, hasTouch: true, isMobile: true });

    for (const onglet of ONGLETS) {
      test(`🔴 ${onglet} : la page n’est jamais plus large que l’écran`, async ({ page }) => {
        await ouvrir(page, onglet);
        const mesure = await quiDeborde(page);
        expect(mesure.fautifs, `des éléments poussent la page à ${mesure.largeurPage} px pour un écran de ${mesure.largeurEcran}`).toEqual([]);
        expect(mesure.largeurPage).toBeLessThanOrEqual(mesure.largeurEcran);
      });
    }

    test('🔴 la barre du haut reste collée : du bas de Capacité, les onglets sont à l’écran et mènent ailleurs', async ({ page }) => {
      await ouvrir(page, 'capacite');
      const entete = page.getByTestId('ops-entete');
      // Qui parle et la révision défilent avec la page ; la barre, elle, ne dépasse pas deux lignes.
      expect((await entete.boundingBox())!.height).toBeLessThan(110);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(2000);
      await expect.poll(async () => Math.round((await entete.boundingBox())!.y)).toBe(0);
      await expect(page.getByTestId('ops-exploitant')).not.toBeInViewport();
      await expect(page.getByRole('button', { name: 'Quitter' })).toBeInViewport();
      // Rien de ce qui défile ne se lit à travers elle : elle est opaque, d'un bord de l'écran à l'autre.
      expect(await entete.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { opaque: getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)', pleineLargeur: r.left <= 0 && r.right >= document.documentElement.clientWidth };
      })).toEqual({ opaque: true, pleineLargeur: true });
      await page.getByTestId('mba-tab-clients').click();
      await expect(page.getByTestId('ops-filtre-espaces')).toBeVisible();
    });

    test('🔴 l’onglet ouvert se voit dans la barre, même le neuvième : elle défile jusqu’à lui, pas la page', async ({ page }) => {
      await ouvrir(page, 'reglages');
      // Presque entier : son trait du bas, qui chevauche d'un pixel celui de la barre, est coupé par elle.
      await expect(page.getByTestId('mba-tab-reglages')).toBeInViewport({ ratio: 0.95 });
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    });

    test('🔴 Capacité : le nom d’une file, d’une route ou d’une tâche se lit, ses chiffres dessous ; jamais une lettre par ligne', async ({ page }) => {
      await ouvrir(page, 'capacite');
      const lignes = await page.locator('[data-ligne-mesure]').evaluateAll((els) => els.map((el) => {
        const nom = el.firstElementChild!.getBoundingClientRect();
        return { texte: (el.firstElementChild!.textContent ?? '').slice(0, 40), largeur: Math.round(nom.width), hauteur: Math.round(nom.height), cadre: Math.round(el.getBoundingClientRect().width) };
      }));
      expect(lignes.length).toBeGreaterThan(10);
      // Un nom tient en trois lignes au plus (16 px la ligne) ; un nom long a la largeur du cadre, jamais une colonne de lettres.
      for (const l of lignes) {
        expect(l.hauteur, `« ${l.texte} » occupe ${l.hauteur} px de haut dans ${l.largeur} px de large`).toBeLessThanOrEqual(50);
        if (l.texte.length > 30) expect(l.largeur, `« ${l.texte} » dans un cadre de ${l.cadre} px`).toBeGreaterThan(l.cadre * 0.7);
      }
    });

    test('🔴 Réglages : chaque e-mail se lit en bloc, son nom sur la largeur du cadre et ses chiffres nommés', async ({ page }) => {
      await ouvrir(page, 'reglages');
      const ligne = page.getByTestId('ops-email-modele_0');
      await ligne.scrollIntoViewIfNeeded();
      const nom = (await ligne.locator('td').first().boundingBox())!;
      expect(nom.width).toBeGreaterThan(telephone.largeur - 100);
      await expect(ligne).toContainText('Envoyés 120');
      await expect(ligne.getByText('Envoyés')).toBeVisible();
      await expect(page.getByTestId('ops-email-ouvrir-modele_0')).toBeInViewport();
    });
  });
}

test.describe('Ops sur un grand écran', () => {
  test('les e-mails restent un tableau : l’en-tête nomme les colonnes, les chiffres ne le répètent pas', async ({ page }) => {
    await ouvrir(page, 'reglages');
    const carte = page.getByTestId('ops-emails');
    await expect(carte.getByRole('columnheader', { name: 'Envoyés' }).first()).toBeVisible();
    await expect(page.getByTestId('ops-email-modele_0').getByText('Envoyés')).toBeHidden();
  });

  test('la barre du haut reste collée là aussi, et rien ne déborde', async ({ page }) => {
    await ouvrir(page, 'capacite');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(async () => Math.round((await page.getByTestId('ops-entete').boundingBox())!.y)).toBe(0);
    expect((await quiDeborde(page)).fautifs).toEqual([]);
  });
});
