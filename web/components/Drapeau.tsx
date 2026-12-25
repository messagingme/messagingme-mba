import type { Langue } from '@/lib/locale';

/**
 * LES DRAPEAUX DES LANGUES DE LA CONSOLE, dessinés : Windows n'affiche pas les emojis drapeaux (il écrit « FR »). Simplifiés pour être
 * lus à 24 px de large : l'Espagne sans son blason, le Brésil sans ses étoiles. Le portugais de la console est celui du
 * Brésil, l'anglais porte le drapeau britannique, comme la vitrine.
 */
const DESSINS: Record<Langue, React.ReactNode> = {
  fr: <><path fill="#fff" d="M0 0h24v16H0z" /><path fill="#0055A4" d="M0 0h8v16H0z" /><path fill="#EF4135" d="M16 0h8v16h-8z" /></>,
  en: (
    <>
      <path fill="#012169" d="M0 0h24v16H0z" />
      <path stroke="#fff" strokeWidth="3.2" d="m0 0 24 16M24 0 0 16" />
      <path stroke="#C8102E" strokeWidth="1.2" d="m0 0 24 16M24 0 0 16" />
      <path stroke="#fff" strokeWidth="5.4" d="M12 0v16M0 8h24" />
      <path stroke="#C8102E" strokeWidth="3.2" d="M12 0v16M0 8h24" />
    </>
  ),
  es: <><path fill="#AA151B" d="M0 0h24v16H0z" /><path fill="#F1BF00" d="M0 4h24v8H0z" /></>,
  pt: <><path fill="#009C3B" d="M0 0h24v16H0z" /><path fill="#FFDF00" d="m12 1.8 9.6 6.2-9.6 6.2L2.4 8z" /><circle cx="12" cy="8" r="3.3" fill="#002776" /></>,
  de: <><path fill="#FFCE00" d="M0 0h24v16H0z" /><path fill="#D00" d="M0 0h24v10.67H0z" /><path fill="#000" d="M0 0h24v5.33H0z" /></>,
  it: <><path fill="#fff" d="M0 0h24v16H0z" /><path fill="#009246" d="M0 0h8v16H0z" /><path fill="#CE2B37" d="M16 0h8v16h-8z" /></>,
  id: <><path fill="#fff" d="M0 0h24v16H0z" /><path fill="#CE1126" d="M0 0h24v8H0z" /></>,
  // L'arabe porte le drapeau des Émirats, notre marché dans la région : il se lit à cette taille, sans écriture.
  ar: <><path fill="#fff" d="M0 0h24v16H0z" /><path fill="#00732F" d="M0 0h24v5.33H0z" /><path fill="#000" d="M0 10.67h24V16H0z" /><path fill="#F00" d="M0 0h6v16H0z" /></>,
  tr: (
    <>
      <path fill="#E30A17" d="M0 0h24v16H0z" /><circle cx="8" cy="8" r="4" fill="#fff" /><circle cx="9" cy="8" r="3.2" fill="#E30A17" />
      <path fill="#fff" d="M11.30 8.00L12.68 7.55L12.68 6.10L13.54 7.27L14.92 6.82L14.06 8.00L14.92 9.18L13.54 8.73L12.68 9.90L12.68 8.45z" />
    </>
  ),
};

/** Décoratif : le nom de la langue est toujours écrit à côté. */
export function Drapeau({ langue, className = 'h-4 w-6' }: { langue: Langue; className?: string }) {
  return (
    <svg viewBox="0 0 24 16" aria-hidden="true" className={`shrink-0 overflow-hidden ring-1 ring-ink-900/10 ${className}`}>
      {DESSINS[langue]}
    </svg>
  );
}
