/**
 * LA DATE D'UN RENDEZ-VOUS EN FRANÇAIS, POUR UN MESSAGE (lot 2 du CSM, demande de Julien du 2026-12-04 : « je vous
 * confirme bien votre rendez-vous à 14 h »). Un agenda envoie la date au format international, souvent en heure
 * universelle (`2026-12-07T13:00:00.000000Z` chez Calendly) ; un champ « date et heure » la range telle quelle
 * (`src/crm/date-iso.ts`), et une variable de modèle la montrerait telle quelle. Le bloc « Fonction JS » des recettes du
 * catalogue la met en forme, dans un champ texte que le modèle lit : « lundi 7 décembre à 14 h ».
 *
 * Le code tourne dans le bac à sable du bloc (QuickJS, `src/workflow/fonction-js.ts`), qui n'a pas `Intl` : les noms des
 * jours et des mois y sont écrits, et l'heure de Paris s'y calcule (heure d'été de l'Union européenne, du dernier dimanche
 * de mars au dernier dimanche d'octobre, à 1 h en heure universelle). Une heure sans fuseau est prise telle quelle, comme
 * l'heure de l'espace ; un décalage sans deux-points (`-0700`, celui d'Acuity) se lit ; un jour seul rend le jour sans
 * heure ; ce qui n'est pas une date repart tel quel ; un champ vide rend un texte vide. Un autre fuseau que Paris : le
 * CSM change les deux décalages, comme le dit le commentaire du code. `tests/csm-date-lisible.test.ts` le joue dans le
 * vrai bac à sable.
 */
export const CODE_DATE_LISIBLE = [
  '// La date au format international, en français et à l’heure de Paris : « lundi 7 décembre à 14 h ».',
  '// Un autre fuseau à l’heure d’été de l’Union européenne : changer les décalages 1 (hiver) et 2 (été) de la ligne « decalage ».',
  '// Sans heure d’été (outre-mer) : le même décalage aux deux. Une autre règle (Amérique du Nord) : ses dates de bascule aussi.',
  "const s = String(valeur).trim().replace(/([+-]\\d{2})(\\d{2})$/, (t, h, m) => h + ':' + m);",
  "if (s === '') return '';",
  "const jours = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];",
  "const mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', "
    + "'novembre', 'décembre'];",
  "const jour = (p) => jours[p.getUTCDay()] + ' ' + p.getUTCDate() + (p.getUTCDate() === 1 ? 'er' : '') + ' ' "
    + '+ mois[p.getUTCMonth()];',
  "if (/^\\d{4}-\\d{2}-\\d{2}$/.test(s)) { const j = new Date(s + 'T12:00:00Z'); return isNaN(j.getTime()) ? s : jour(j); }",
  'const sansFuseau = /T\\d{2}:\\d{2}(:\\d{2}(\\.\\d+)?)?$/.test(s);',
  "const d = new Date(sansFuseau ? s + 'Z' : s);",
  'if (isNaN(d.getTime())) return s;',
  'const an = d.getUTCFullYear();',
  'const bascule = (m) => { const b = new Date(Date.UTC(an, m + 1, 0, 1)); '
    + 'b.setUTCDate(b.getUTCDate() - b.getUTCDay()); return b.getTime(); };',
  'const decalage = sansFuseau ? 0 : (d.getTime() >= bascule(2) && d.getTime() < bascule(9) ? 2 : 1);',
  'const p = new Date(d.getTime() + decalage * 3600000);',
  'const mn = p.getUTCMinutes();',
  "return jour(p) + ' à ' + p.getUTCHours() + ' h' + (mn ? ' ' + String(mn).padStart(2, '0') : '');",
].join('\n');
