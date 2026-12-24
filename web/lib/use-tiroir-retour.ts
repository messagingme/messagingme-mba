import { useEffect, useRef, useState } from 'react';

/**
 * UN TIROIR DE TÉLÉPHONE QUE LE RETOUR FERME (geste ou bouton), au lieu de quitter la page. Il pose une entrée d'historique à
 * l'ouverture, sous le doigt (Chrome sur Android saute celles qu'aucun geste n'a posées), et se ferme en la consommant.
 * L'Inbox, qui empile deux couches, tient les siennes (`app/inbox/page.tsx`).
 */
export function useTiroirRetour(): {
  ouvert: boolean;
  ouvrir: () => void;
  fermer: () => void;
  /** Au clic d'un lien du tiroir, qui porte `replace={ouvert}` : l'écran choisi prend la place de l'entrée du tiroir. */
  suivre: (e: { preventDefault: () => void }, href: string) => void;
} {
  const [ouvert, setOuvert] = useState(false);
  const retourEnCours = useRef(false);

  useEffect(() => {
    if (!ouvert) return;
    retourEnCours.current = false;
    const surRetour = (): void => setOuvert(false);
    window.addEventListener('popstate', surRetour);
    return () => window.removeEventListener('popstate', surRetour);
  }, [ouvert]);

  const ouvrir = (): void => {
    if (ouvert) return;
    window.history.pushState(null, '');
    setOuvert(true);
  };
  /** Un double appui ne recule qu'une fois : le second quitterait la page. */
  const fermer = (): void => {
    if (retourEnCours.current) return;
    retourEnCours.current = true;
    window.history.back();
  };
  return {
    ouvert,
    ouvrir,
    fermer,
    suivre: (e, href) => {
      if (!ouvert) return;
      // L'écran où l'on est déjà : rien à remplacer, le tiroir se ferme et son entrée part avec lui.
      if (href === `${window.location.pathname}${window.location.search}`) { e.preventDefault(); fermer(); } else setOuvert(false);
    },
  };
}
