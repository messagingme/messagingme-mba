import { describe, it, expect } from 'vitest';
import { FRANCAIS_DE, typographieDe } from '../scripts/vitrine/allemand';
import { verifierLangue } from './vitrine-langue-traduite';
import { lire, pagesHtml } from './vitrine-lecture';

/** LA VITRINE ALLEMANDE (2026-12-30) : le contrôle commun aux langues traduites, puis ce qui n'est vrai que d'elle. */
verifierLangue('de');

const allemandes = () => pagesHtml().filter((p) => p.startsWith('de/'));
/** Ce qu'on lit à l'écran : ni scripts, ni styles, ni balises, ni commandes à recopier. */
const lisible = (html: string): string => html.replace(/<(script|style|pre|code)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ');

describe('ce qui n’est qu’allemand', () => {
  it('« des », « an », « Text » ne sont pas du français ; une phrase française, si', () => {
    for (const t of ['Der Name des Kunden', 'an Ihr Team', 'Den Text einfügen', 'für jede Nummer', 'Größe']) expect(FRANCAIS_DE.test(t), t).toBe(false);
    for (const t of ['Votre numéro', 'modèle', 'l’agent', 'Voir la page avec Claude', 'Sur la page']) expect(FRANCAIS_DE.test(t), t).toBe(true);
  });

  it('la typographie : guillemets allemands collés, pas d’espace avant « : », et un script intact', () => {
    expect(typographieDe('<p>Auf «&nbsp;<b>Speichern</b>&nbsp;»&nbsp;: fertig</p><script>a = "x\u00a0: «y»"</script>')).toBe('<p>Auf „<b>Speichern</b>“: fertig</p><script>a = "x\u00a0: «y»"</script>');
    for (const p of allemandes()) expect(lisible(lire(p)).match(/.{0,40}[«»].{0,40}/u)?.[0], p).toBeUndefined();
  });

  it('elle vouvoie partout (« Sie », comme la console)', () => {
    // « Date du RDV (Calendly) » est le nom français d'un champ que le produit crée : cité tel quel.
    for (const p of allemandes()) expect(lisible(lire(p)).replace(/„Date du RDV \(Calendly\)“/g, '').match(/.{0,40}(?<!\p{L})(?:du|dich|dir|dein|deine[mnrs]?|euch|euer|eure[mnrs]?)(?!\p{L}).{0,40}/iu)?.[0], p).toBeUndefined();
  });

  it('le pied dit la même définition que l’Organization de son accueil', () => {
    const org = /"@type": "Organization"[\s\S]*?"description": "([^"]*)"/.exec(lire('de/index.html'))?.[1];
    expect(org).toBeTruthy();
    for (const page of allemandes()) expect(lire(page), page).toContain(`<p class="pied-definition">${org}</p>`);
  });
});
