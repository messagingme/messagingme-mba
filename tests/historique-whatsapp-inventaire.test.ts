import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

/**
 * L'INVENTAIRE DE L'HISTORIQUE WHATSAPP (spec du 2026-12-22, risques 1 et 2). Décision de Julien : lecture par l'équipe
 * seule. Les anciens messages vivent dans leur table pour que l'agent IA, l'analyse, les statistiques et les tiers ne les
 * voient pas par construction : un fichier de plus qui nomme cette table rend ce test rouge et se justifie ici.
 */
const RACINE = new URL('../src/', import.meta.url);
const fichiers = (dossier: URL, prefixe = 'src/'): string[] => readdirSync(dossier, { withFileTypes: true }).flatMap((e) => (
  e.isDirectory() ? fichiers(new URL(`${e.name}/`, dossier), `${prefixe}${e.name}/`) : e.name.endsWith('.ts') ? [`${prefixe}${e.name}`] : []));
const lire = (f: string): string => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('l’inventaire de l’historique WhatsApp', () => {
  it('🔴 la table des messages repris n’est nommée que par l’import et l’Inbox', () => {
    expect(fichiers(RACINE).filter((f) => lire(f).includes('messages_repris')).sort())
      .toEqual(['src/historique-whatsapp/store.pg.ts', 'src/inbox/store.pg.ts']);
  });

  it('🔴 l’import est un chemin de masse : il n’enfile rien et n’émet aucun événement', () => {
    const module = fichiers(new URL('historique-whatsapp/', RACINE), 'src/historique-whatsapp/');
    expect(module.length).toBeGreaterThan(1);
    expect(module.filter((f) => /enqueue\(|\.publier|emettre|from '\.\.\/(queue|automation|evenements|hubspot|analysis|agent)\//.test(lire(f)))).toEqual([]);
  });
});
