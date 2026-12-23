import { useEffect, useState } from 'react';

/** Le point de rupture `lg` de Tailwind : en dessous, la console se plie au téléphone (tiroirs, conversation plein écran). */
const LARGE = '(min-width: 1024px)';

/**
 * L'écran est-il sous `lg` ? Faux au premier rendu (l'ordinateur), puis suivi. Pour ce que des classes `max-lg:` ne savent
 * pas faire : ne monter un bloc qu'à un endroit, poser une entrée d'historique.
 */
export function useEcranEtroit(): boolean {
  const [etroit, setEtroit] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(LARGE);
    const suivre = (): void => setEtroit(!mq.matches);
    suivre();
    mq.addEventListener('change', suivre);
    return () => mq.removeEventListener('change', suivre);
  }, []);
  return etroit;
}
