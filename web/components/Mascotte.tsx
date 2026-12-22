'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * LA MASCOTTE DE MESSAGING ME (variante A, « la bulle qui parle », choisie par Julien le 2026-12-21 parmi trois maquettes).
 *
 * Le logo entier, sans retouche de sa géométrie (`Logo.tsx`) : la bulle reçoit deux yeux et un sourire, ses trois points
 * reviennent quand elle réfléchit, les deux chevrons saluent puis prennent de l'élan. Quatre états, animés en CSS
 * (`.mascotte` dans `app/globals.css`), immobiles sous « réduire les animations ».
 *
 * Décorative : `aria-hidden`, jamais de texte alternatif (elle accompagne toujours un texte qui dit la même chose).
 */
export type EtatMascotte = 'accueil' | 'ecoute' | 'reflechit' | 'content';

const BULLE = 'M60 2H414L588 216L414 430H60A60 60 0 0 1 0 370V62A60 60 0 0 1 60 2Z';
const CHEVRON_BLEU = 'M439 0H550L724 216L550 432H439L613 216Z';
const CHEVRON_VERT = 'M573 0H684L858 216L684 432H573L747 216Z';
/** La viewBox laisse la place au saut et au salut, qui sortent du tracé du logo. */
const VUE = '-40 -70 940 570';
/** Le décalage maximal des pupilles, en unités du dessin. */
const REGARD_X = 22;
const REGARD_Y = 18;

function Oeil({ x, regard }: { x: number; regard: { x: number; y: number } }) {
  return (
    <g transform={`translate(${x} 180)`}>
      <g className="mascotte-paupiere">
        <g className="mascotte-ouvert">
          <ellipse rx="54" ry="60" fill="#fff" />
          <g className="mascotte-pupille" style={{ transform: `translate(${regard.x}px, ${regard.y}px)` }}>
            <circle r="27" fill="#212551" />
            <circle cx="9" cy="-10" r="8" fill="#fff" />
          </g>
        </g>
        <path className="mascotte-heureux" d="M-46 12Q0-48 46 12" fill="none" stroke="#fff" strokeWidth="18" strokeLinecap="round" />
      </g>
    </g>
  );
}

export function Mascotte({ etat, taille = 64, suitLeCurseur = false, className = '' }: {
  etat: EtatMascotte;
  /** La largeur, en pixels ; la hauteur suit. */
  taille?: number;
  /** Les yeux suivent le pointeur (écran de choix, chat). Ignoré sous « réduire les animations ». */
  suitLeCurseur?: boolean;
  className?: string;
}) {
  const ref = useRef<SVGSVGElement | null>(null);
  const [regard, setRegard] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (!suitLeCurseur) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    let image = 0;
    const borne = (v: number, m: number) => Math.max(-m, Math.min(m, v));
    const suivre = (e: PointerEvent) => {
      if (image) return;
      const { clientX, clientY } = e;
      image = requestAnimationFrame(() => {
        image = 0;
        const r = ref.current?.getBoundingClientRect();
        if (!r) return;
        setRegard({
          x: borne((clientX - (r.left + r.width * 0.33)) / 10, REGARD_X),
          y: borne((clientY - (r.top + r.height * 0.42)) / 10, REGARD_Y),
        });
      });
    };
    const appliquer = () => {
      window.removeEventListener('pointermove', suivre);
      if (mq.matches) setRegard({ x: 0, y: 0 });
      else window.addEventListener('pointermove', suivre);
    };
    appliquer();
    mq.addEventListener('change', appliquer);
    return () => {
      window.removeEventListener('pointermove', suivre);
      mq.removeEventListener('change', appliquer);
      if (image) cancelAnimationFrame(image);
    };
  }, [suitLeCurseur]);

  // Quand elle réfléchit, elle regarde en l'air ; contente, elle ferme les yeux : le curseur ne compte plus.
  const yeux = etat === 'reflechit' ? { x: -12, y: -22 } : etat === 'content' ? { x: 0, y: 0 } : regard;

  return (
    <svg
      ref={ref}
      viewBox={VUE}
      width={taille}
      height={Math.round((taille * 570) / 940)}
      className={`mascotte mascotte-${etat} shrink-0 overflow-visible ${className}`}
      aria-hidden="true"
      focusable="false"
      data-etat={etat}
    >
      <g className="mascotte-corps">
        <path d={BULLE} fill="#212551" />
        <Oeil x={150} regard={yeux} />
        <Oeil x={310} regard={yeux} />
        <path className="mascotte-bouche" d="M190 292Q230 326 270 292" fill="none" stroke="#fff" strokeWidth="16" strokeLinecap="round" />
        <g className="mascotte-points" fill="#fff">
          <circle cx="190" cy="305" r="15" />
          <circle cx="230" cy="305" r="15" />
          <circle cx="270" cy="305" r="15" />
        </g>
      </g>
      <path className="mascotte-chevron" d={CHEVRON_BLEU} fill="#009BFF" />
      <path className="mascotte-chevron mascotte-chevron-vert" d={CHEVRON_VERT} fill="#17C74E" />
    </svg>
  );
}
