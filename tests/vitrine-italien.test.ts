import { describe, it, expect } from 'vitest';
import { FRANCAIS_IT } from '../scripts/vitrine/italien';
import { verifierLangue } from './vitrine-langue-traduite';
import { lire, pagesHtml } from './vitrine-lecture';

/** LA VITRINE ITALIENNE (2026-12-30) : le contrôle commun aux langues traduites, puis ce qui n'est vrai que d'elle. */
verifierLangue('it');

const italiennes = () => pagesHtml().filter((p) => p.startsWith('it/'));
/** Ce qu'on lit à l'écran : ni scripts, ni styles, ni balises, ni commandes à recopier. */
const lisible = (html: string): string => html.replace(/<(script|style|pre|code)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ');

describe('ce qui n’est qu’italien', () => {
  it('« è », « perché », « il », « qui » ne sont pas du français ; une phrase française, si', () => {
    for (const t of ['È già pronto', 'perché può farlo da qui', 'l’app e il suo numero', 'le scrive, ne parla', 'più velocità']) expect(FRANCAIS_IT.test(t), t).toBe(false);
    for (const t of ['Votre numéro', 'modèle', 'déjà', 'Voir la page avec Claude', 'Sur la page', 'qu’il']) expect(FRANCAIS_IT.test(t), t).toBe(true);
  });

  it('elle vouvoie partout (« Lei », comme la console)', () => {
    for (const p of italiennes()) expect(lisible(lire(p)).match(/.{0,40}(?<!\p{L})(?:tu|tuo|tua|tuoi|tue|puoi|vuoi|hai|devi|vostr[oaie])(?!\p{L}).{0,40}/iu)?.[0], p).toBeUndefined();
  });

  it('les guillemets sont les italiens, collés au texte', () => {
    for (const p of italiennes()) expect(lisible(lire(p)).match(/.{0,40}(?:[„“”]|«&nbsp;|&nbsp;»).{0,40}/u)?.[0], p).toBeUndefined();
  });

  it('le pied dit la même définition que l’Organization de son accueil', () => {
    const org = /"@type": "Organization"[\s\S]*?"description": "([^"]*)"/.exec(lire('it/index.html'))?.[1];
    expect(org).toBeTruthy();
    for (const page of italiennes()) expect(lire(page), page).toContain(`<p class="pied-definition">${org}</p>`);
  });
});
