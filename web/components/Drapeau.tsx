import type { Langue } from '@/lib/locale';

/**
 * LES DRAPEAUX DES SIX LANGUES, dessinés : Windows n'affiche pas les emojis drapeaux (il écrit « FR »). Simplifiés pour être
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
};

/** Décoratif : le nom de la langue est toujours écrit à côté. */
export function Drapeau({ langue, className = 'h-4 w-6' }: { langue: Langue; className?: string }) {
  return (
    <svg viewBox="0 0 24 16" aria-hidden="true" className={`shrink-0 overflow-hidden ring-1 ring-ink-900/10 ${className}`}>
      {DESSINS[langue]}
    </svg>
  );
}
