import { ouvrirMonWhatsApp } from './espace-agence';

/** Les pages que l'espace d'une agence montre dans SA coquille ; toute autre est celle de son propre WhatsApp. */
const PAGES_D_AGENCE: ReadonlySet<string> = new Set(['clients', 'agence', 'admin', 'compte', 'support']);

/** Un lien « ouvrir CET espace, à CETTE page » (`lienDansLEspace`, `src/mcp/ecran.ts`). `de` : l'espace de l'agence qui l'a reçu. */
export interface LienEspace { espace: string; de: string | null; vers: string }

/**
 * 🔴 `vers` vient de l'adresse : seulement un chemin de la console. `//ailleurs` et `/\ailleurs` en sortent, et `/.//ailleurs` aussi, une
 * fois ses points résolus : c'est le chemin RENDU qui se juge.
 */
export function lireLienEspace(recherche: string, origine: string): LienEspace | null {
  const p = new URLSearchParams(recherche);
  const [espace, vers] = [p.get('e'), p.get('vers')];
  if (!espace || !vers?.startsWith('/')) return null;
  try {
    const u = new URL(vers, origine);
    return u.origin === origine && !u.pathname.startsWith('//') ? { espace, de: p.get('de'), vers: u.pathname + u.search + u.hash } : null;
  } catch {
    return null;
  }
}

/** L'agence qui vient sur une page de son propre WhatsApp : sans cette marque, la console la ramènerait à ses clients. */
export function noterMonWhatsApp(l: LienEspace): void {
  if (l.de === l.espace && !PAGES_D_AGENCE.has(l.vers.split(/[/?#]/)[1] ?? '')) ouvrirMonWhatsApp(l.espace);
}
