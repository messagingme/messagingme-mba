import { useEffect, useRef, type RefObject } from 'react';

/** Ferme un menu ouvert au clic en dehors de lui et à la touche Échap. */
export function useFermerDehors(ref: RefObject<HTMLElement | null>, ouvert: boolean, fermer: () => void): void {
  const dernier = useRef(fermer);
  dernier.current = fermer;
  useEffect(() => {
    if (!ouvert) return;
    const surClic = (e: MouseEvent): void => { if (ref.current && !ref.current.contains(e.target as Node)) dernier.current(); };
    const surTouche = (e: KeyboardEvent): void => { if (e.key === 'Escape') dernier.current(); };
    document.addEventListener('mousedown', surClic);
    document.addEventListener('keydown', surTouche);
    return () => {
      document.removeEventListener('mousedown', surClic);
      document.removeEventListener('keydown', surTouche);
    };
  }, [ref, ouvert]);
}
