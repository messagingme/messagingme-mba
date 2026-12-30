import { ouvrirMonWhatsApp } from './espace-agence';

/** Les pages que l'espace d'une agence montre dans SA coquille ; toute autre est celle de son propre WhatsApp. */
const PAGES_D_AGENCE: ReadonlySet<string> = new Set(['clients', 'agence', 'admin', 'compte', 'support']);

/** Un lien « ouvrir CET espace, à CETTE page » (`lienDansLEspace`, `src/mcp/ecran.ts`). `de` : l'espace de l'agence qui l'a reçu. */
export interface LienEspace { espace: string; de: string | null; vers: string }

/**
 * 🔴 `vers` vient de l'adresse : seulement un chemin de la console. `//ailleurs` et `/\ailleurs` en sortent, et `/.//ailleurs` aussi, une
 * fois ses points résolus : c'est le chemin RENDU qui se juge.
 */
export function cheminDeLaConsole(vers: string | null, origine: string): string | null {
  if (!vers?.startsWith('/')) return null;
  try {
    const u = new URL(vers, origine);
    return u.origin === origine && !u.pathname.startsWith('//') ? u.pathname + u.search + u.hash : null;
  } catch {
    return null;
  }
}

export function lireLienEspace(recherche: string, origine: string): LienEspace | null {
  const p = new URLSearchParams(recherche);
  const espace = p.get('e');
  const vers = cheminDeLaConsole(p.get('vers'), origine);
  return espace && vers !== null ? { espace, de: p.get('de'), vers } : null;
}

/**
 * La connexion, qui ramène ICI une fois la session ouverte. Sans elle, un lien ouvert par quelqu'un qui n'est pas connecté (donné par
 * une IA, reçu par e-mail) menait à l'accueil. Se déconnecter soi-même va à `/login` tout court.
 * `espace` : celui de la page, que la connexion ne redemande pas à qui en a plusieurs. Par défaut, celui que l'adresse nomme (`?e=`).
 */
export function connexionPuisIci(espace = new URLSearchParams(window.location.search).get('e')): string {
  const { pathname, search, hash } = window.location;
  return `/login?${new URLSearchParams({ vers: pathname + search + hash, ...(espace ? { e: espace } : {}) }).toString()}`;
}

/** L'agence qui vient sur une page de son propre WhatsApp : sans cette marque, la console la ramènerait à ses clients. */
export function noterMonWhatsApp(l: LienEspace): void {
  if (l.de === l.espace && !PAGES_D_AGENCE.has(l.vers.split(/[/?#]/)[1] ?? '')) ouvrirMonWhatsApp(l.espace);
}
