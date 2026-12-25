'use client';

import { useEffect, useId, useState } from 'react';
import { elementDuRepere } from '@/lib/element-repere';

/**
 * LA FLÈCHE DU CSM (lot 4 du CSM virtuel, livraison 4.4) : tirée de la phrase liée du panneau
 * (`[data-fleche-source=…]`, un lien `[phrase](repere:cle)` du texte du CSM) jusqu'à la zone qu'elle nomme
 * (`[data-testid=…]`), que `CadreRepere` entoure. Les deux se relisent toutes les 400 ms, au défilement et au
 * redimensionnement : la flèche suit la page qui bouge, et disparaît tant que l'un des deux bouts n'est pas affiché.
 * Une couche SVG sur toute la fenêtre, qui ne prend aucun clic.
 */
const RELECTURE_MS = 400;
/** Sous cette largeur, le panneau couvre la page (une feuille) : ni flèche ni cadre, ils viseraient une zone cachée. */
export const LARGEUR_GUIDAGE_MIN = 1024;

type Point = { x: number; y: number };

function visible(el: Element | null): DOMRect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? r : null;
}

/** Le tracé : du bord de la phrase tourné vers la zone, au bord de la zone tourné vers la phrase, en courbe douce. */
export function traceDeLaFleche(source: DOMRect, cible: DOMRect): { d: string; fin: Point } {
  const versLaGauche = cible.left + cible.width / 2 < source.left;
  const debut: Point = { x: versLaGauche ? source.left - 4 : source.right + 4, y: source.top + source.height / 2 };
  const fin: Point = {
    x: versLaGauche ? cible.right + 8 : cible.left - 8,
    y: Math.min(Math.max(debut.y, cible.top + 12), cible.bottom - 12),
  };
  const ecart = Math.max(40, Math.abs(debut.x - fin.x) * 0.4) * (versLaGauche ? -1 : 1);
  return { d: `M ${debut.x} ${debut.y} C ${debut.x + ecart} ${debut.y}, ${fin.x - ecart} ${fin.y}, ${fin.x} ${fin.y}`, fin };
}

export function FlecheRepere({ source, testid }: { source: string; testid: string }) {
  const [trace, setTrace] = useState<string | null>(null);
  // Une pointe par flèche : plusieurs flèches à l'écran (essai 371) ne partagent pas un `id`, unique dans la page.
  const pointe = `csm-pointe-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;

  useEffect(() => {
    const tic = () => {
      const s = visible(document.querySelector(`[data-fleche-source="${CSS.escape(source)}"]`));
      const c = visible(elementDuRepere(testid));
      // La phrase doit être visible dans le fil (un message qui a défilé hors de lui garde une boîte), et la zone, dans la
      // fenêtre : sinon la flèche partirait d'un point hors du panneau, ou viserait hors de l'écran (relecture de la 4.4 b).
      const fil = visible(document.querySelector('[data-testid="csm-fil"]'));
      const milieu = s === null ? 0 : s.top + s.height / 2;
      const dansLeFil = s !== null && (fil === null || (milieu >= fil.top && milieu <= fil.bottom));
      const dansLaFenetre = c !== null && c.bottom > 0 && c.top < window.innerHeight && c.right > 0 && c.left < window.innerWidth;
      const d = window.innerWidth >= LARGEUR_GUIDAGE_MIN && dansLeFil && dansLaFenetre ? traceDeLaFleche(s, c).d : null;
      setTrace((avant) => (avant === d ? avant : d));
    };
    tic();
    const minuteur = window.setInterval(tic, RELECTURE_MS);
    window.addEventListener('scroll', tic, true);
    window.addEventListener('resize', tic);
    return () => {
      window.clearInterval(minuteur);
      window.removeEventListener('scroll', tic, true);
      window.removeEventListener('resize', tic);
    };
  }, [source, testid]);

  if (trace === null) return null;
  return (
    <svg aria-hidden="true" data-testid="csm-fleche" data-cible={testid}
      className="pointer-events-none fixed left-0 top-0 z-[46] h-screen w-screen overflow-visible text-brand-500">
      <defs>
        <marker id={pointe} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
        </marker>
      </defs>
      <path d={trace} fill="none" stroke="currentColor" strokeWidth={2.5} strokeDasharray="6 4" markerEnd={`url(#${pointe})`} />
    </svg>
  );
}
