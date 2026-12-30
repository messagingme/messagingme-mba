import { describe, it, expect } from 'vitest';
import { FRANCAIS_ES, typographieEs } from '../scripts/vitrine/espagnol';
import { verifierLangue } from './vitrine-langue-traduite';
import { lire, pagesHtml } from './vitrine-lecture';

/** LA VITRINE ESPAGNOLE (2026-12-30) : le contrôle commun aux langues traduites, puis ce qui n'est vrai que d'elle. */
verifierLangue('es');

const espagnoles = () => pagesHtml().filter((p) => p.startsWith('es/'));
/** Ce qu'on lit à l'écran : ni scripts, ni styles, ni balises, ni commandes à recopier. */
const lisible = (html: string): string => html.replace(/<(script|style|pre|code)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ');

describe('ce qui n’est qu’espagnol', () => {
  it('« está », « le escribe », « al sur » ne sont pas du français ; une phrase française, si', () => {
    for (const t of ['Todo está listo.', 'Su cliente le escribe.', 'al sur, ni un día más', 'un número']) expect(FRANCAIS_ES.test(t), t).toBe(false);
    for (const t of ['Votre numéro', 'modèle', 'l’agent', 'Voir la page avec Claude']) expect(FRANCAIS_ES.test(t), t).toBe(true);
  });

  it('la typographie : ni espace avant « : », ni dans les guillemets, et un script intact', () => {
    expect(typographieEs('<p>Pulse «&nbsp;<b>Guardar</b>&nbsp;»&nbsp;: listo</p><script>a = "x\u00a0: y"</script>')).toBe('<p>Pulse «<b>Guardar</b>»: listo</p><script>a = "x\u00a0: y"</script>');
  });

  it('elle vouvoie partout (« usted », comme la console)', () => {
    for (const p of espagnoles()) expect(lisible(lire(p)).match(/.{0,40}(?<!\p{L})(?:tú|tus|contigo|vosotros|vuestr[oa]s?|puedes|tienes|quieres|necesitas)(?!\p{L}).{0,40}/iu)?.[0], p).toBeUndefined();
  });

  it('le pied dit la même définition que l’Organization de son accueil', () => {
    const org = /"@type": "Organization"[\s\S]*?"description": "([^"]*)"/.exec(lire('es/index.html'))?.[1];
    expect(org).toBeTruthy();
    for (const page of espagnoles()) expect(lire(page), page).toContain(`<p class="pied-definition">${org}</p>`);
  });

});
