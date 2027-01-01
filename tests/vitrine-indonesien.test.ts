import { describe, it, expect } from 'vitest';
import { FRANCAIS_ID } from '../scripts/vitrine/indonesien';
import { verifierLangue } from './vitrine-langue-traduite';
import { lire, pagesHtml } from './vitrine-lecture';

/** LA VITRINE INDONÉSIENNE (2027-01-01) : le contrôle commun aux langues traduites, puis ce qui n'est vrai que d'elle. */
verifierLangue('id');

const indonesiennes = () => pagesHtml().filter((p) => p.startsWith('id/'));
/** Ce qu'on lit à l'écran : ni scripts, ni styles, ni balises, ni commandes à recopier. */
const lisible = (html: string): string => html.replace(/<(script|style|pre|code)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ');

describe('ce qui n’est qu’indonésien', () => {
  it('une phrase indonésienne n’a pas l’air française ; une phrase française, si', () => {
    for (const t of ['Hubungkan nomor WhatsApp saya', 'dari konsol atau lewat AI Anda', 'template, lalu kirim']) expect(FRANCAIS_ID.test(t), t).toBe(false);
    for (const t of ['Votre numéro', 'modèle', 'déjà', 'Voir la page avec Claude', 'Sur la page', 'l’application']) expect(FRANCAIS_ID.test(t), t).toBe(true);
  });

  it('elle vouvoie partout (« Anda », avec sa majuscule, comme la console)', () => {
    for (const p of indonesiennes()) {
      expect(lisible(lire(p)).match(/.{0,40}(?<!\p{L})(?:kamu|engkau|kalian|nggak|gak|banget)(?!\p{L}).{0,40}/iu)?.[0], p).toBeUndefined();
      expect(lisible(lire(p)).match(/.{0,40}(?<!\p{L})anda(?!\p{L}).{0,40}/u)?.[0], p).toBeUndefined();
    }
  });

  it('les guillemets sont ceux de la console, collés au texte', () => {
    for (const p of indonesiennes()) expect(lisible(lire(p).replace(/<\/?(?:strong|b|em|a|code|span)\b[^>]*>/g, '')).match(/.{0,40}(?:[«»„]|“(?:\s|&nbsp;)|(?:\s|&nbsp;)”).{0,40}/u)?.[0], p).toBeUndefined();
  });

  it('le pied dit la même définition que l’Organization de son accueil', () => {
    const org = /"@type": "Organization"[\s\S]*?"description": "([^"]*)"/.exec(lire('id/index.html'))?.[1];
    expect(org).toBeTruthy();
    for (const page of indonesiennes()) expect(lire(page), page).toContain(`<p class="pied-definition">${org}</p>`);
  });
});
