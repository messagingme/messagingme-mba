import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

/**
 * L'INVENTAIRE DE L'HISTORIQUE WHATSAPP (spec du 2026-12-22, risques 1 et 2). Décision de Julien : lecture par l'équipe, et
 * par son Claude ou sa clé d'API depuis le 2026-12-24 (la formule Free n'a pas d'Inbox). Les anciens messages vivent dans
 * leur table pour que l'agent IA, l'analyse, les statistiques et HubSpot ne les voient pas par construction : un fichier de
 * plus qui nomme cette table rend ce test rouge et se justifie ici.
 */
const RACINE = new URL('../src/', import.meta.url);
const fichiers = (dossier: URL, prefixe = 'src/'): string[] => readdirSync(dossier, { withFileTypes: true }).flatMap((e) => (
  e.isDirectory() ? fichiers(new URL(`${e.name}/`, dossier), `${prefixe}${e.name}/`) : e.name.endsWith('.ts') ? [`${prefixe}${e.name}`] : []));
const lire = (f: string): string => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('l’inventaire de l’historique WhatsApp', () => {
  it('🔴 la table des messages repris n’est nommée que par l’import, l’Inbox et la lecture des fils par l’API', () => {
    expect(fichiers(RACINE).filter((f) => lire(f).includes('messages_repris')).sort())
      .toEqual(['src/api/conversations-v1.pg.ts', 'src/historique-whatsapp/store.pg.ts', 'src/inbox/store.pg.ts']);
  });

  it('🔴 les lectures du magasin qui les rendent n’ont que deux appelants : l’écran de l’Inbox et l’outil de Claude', () => {
    expect(fichiers(RACINE).filter((f) => /avecRepris: true \}\)|getDerniersRepris\(/.test(lire(f))).sort())
      .toEqual(['src/inbox/ouverture.ts', 'src/inbox/store.pg.ts', 'src/mcp/outils.ts']);
  });

  it('🔴 l’import est un chemin de masse : il n’enfile rien et n’émet aucun événement', () => {
    const module = fichiers(new URL('historique-whatsapp/', RACINE), 'src/historique-whatsapp/');
    expect(module.length).toBeGreaterThan(1);
    expect(module.filter((f) => /enqueue\(|\.publier|emettre|from '\.\.\/(queue|automation|evenements|hubspot|analysis|agent)\//.test(lire(f)))).toEqual([]);
  });
});
