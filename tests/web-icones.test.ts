import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * LES ICÔNES DE LA CONSOLE : UNE FAMILLE (Phosphor), UNE ÉPAISSEUR, UNE TAILLE PAR CONTEXTE (passe 2 de la
 * refonte, 2026-09-25). La console mélangeait des emojis posés comme icônes, des tracés SVG écrits à la main
 * en six épaisseurs et des flèches Unicode. `web/components/Icone.tsx` est désormais le seul point d'entrée.
 */

const RACINE = join(__dirname, '..', 'web');

function fichiers(dossier: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dossier)) {
    const p = join(dossier, e);
    if (statSync(p).isDirectory()) out.push(...fichiers(p));
    else if (/\.(ts|tsx)$/.test(e) && !/\.test\.ts$/.test(e)) out.push(p);
  }
  return out;
}

const SOURCES = ['app', 'components', 'lib'].flatMap((d) => fichiers(join(RACINE, d)));
const rel = (f: string): string => f.slice(RACINE.length + 1).split('\\').join('/');
const code = (f: string): string =>
  readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('Les icônes de la console', () => {
  it('🔴 seul `components/Icone.tsx` importe Phosphor : c’est lui qui tient l’épaisseur et les tailles', () => {
    const fautifs = SOURCES.filter((f) => rel(f) !== 'components/Icone.tsx' && /@phosphor-icons\/react/.test(code(f))).map(rel);
    expect(fautifs).toEqual([]);
    const icone = readFileSync(join(RACINE, 'components', 'Icone.tsx'), 'utf8');
    // Une seule épaisseur, écrite une fois.
    expect([...icone.matchAll(/weight="([a-z]+)"/g)].map((m) => m[1])).toEqual(['regular']);
  });

  it('🔴 aucun emoji utilisé comme icône dans le code de la console', () => {
    // Les emojis qui restent sont du CONTENU : la table du sélecteur d'emojis, et des exemples de message
    // (un placeholder, une réponse d'agent montrée dans un aperçu) que le destinataire verrait tels quels.
    const CONTENU = new Set([
      'lib/emojis.ts', 'components/SelecteurEmojis.tsx', 'components/CarouselForm.tsx', 'components/TemplateForm.tsx',
      'components/PubApercu.tsx',
      // La boutade de la question du paiement (« Eh oui, Meta facture chaque modèle que vous envoyez », Julien,
      // 2026-12-18) : un clin d'œil en fin de phrase, le même que la vitrine, pas une icône.
      'lib/questions-numero.ts',
      // La main qui salue, au premier écran d'un espace neuf (Julien, 2026-12-23) : un bonjour, pas une icône.
      'components/AccueilTunnel.tsx',
      // La fête du numéro connecté (Julien, 2026-12-29) : la fin du tunnel, pas une icône.
      'components/AnnonceConnecte.tsx',
    ]);
    const fautifs: string[] = [];
    for (const f of SOURCES) {
      if (CONTENU.has(rel(f))) continue;
      for (const m of code(f).matchAll(/\p{Extended_Pictographic}/gu)) fautifs.push(`${rel(f)} : ${m[0]}`);
    }
    expect(fautifs).toEqual([]);
  });

  it('🔴 aucun tracé d’icône écrit à la main : un `<svg>` n’est plus qu’un logo, un graphique ou un aperçu', () => {
    const PERMIS = new Set([
      // Logos de marque.
      'components/Logo.tsx', 'components/LogosCanaux.tsx', 'lib/logos-llm.ts',
      // Les drapeaux des langues (2026-12-22) : Windows n'affiche pas les emojis drapeaux.
      'components/Drapeau.tsx',
      // La mascotte : le logo animé (variante A, 2026-12-21).
      'components/Mascotte.tsx',
      // Graphiques de données.
      'components/DailyChart.tsx', 'components/NuageQualitatifCard.tsx', 'components/TableauHistogramme.tsx',
      'components/ConversationAnalysisCard.tsx', 'components/analytics/PerformanceCourbe.tsx', 'components/analytics/CourbeRoi.tsx',
      // Maquettes de ce que le destinataire verra.
      'components/WhatsAppPreview.tsx', 'components/PubApercu.tsx',
      // Les téléphones du tunnel du numéro : l'iPhone de WhatsApp Business et la liste des conversations (lot 2, 2026-12-17).
      'components/MaquettesTelephone.tsx',
      // La flèche que le CSM tire d'une phrase du panneau vers une zone de l'écran : un tracé calculé, pas une icône.
      'components/FlecheRepere.tsx',
    ]);
    const fautifs = SOURCES.filter((f) => !PERMIS.has(rel(f)) && /<svg\b/.test(code(f))).map(rel);
    expect(fautifs).toEqual([]);
    // La barre de navigation désigne ses icônes par leur NOM, plus par un tracé.
    expect(readFileSync(join(RACINE, 'lib', 'nav.ts'), 'utf8')).not.toMatch(/:\s*'M[\d.]/);
  });
});
