'use client';

import { useState } from 'react';
import { useMarque } from '@/lib/marque-contexte';

/**
 * Logo Messaging Me : la bulle navy aux trois points, suivie de deux chevrons (bleu, vert). Géométrie relevée sur
 * le PNG de la marque (2026-10-06), à 1 % près. Les points sont des trous (`evenodd`), ils laissent voir le fond.
 * Le logo est deux fois plus large que haut : on le dimensionne par sa hauteur, avec `w-auto`.
 */
const LOGO_BULLE =
  'M60 2H414L588 216L414 430H60A60 60 0 0 1 0 370V62A60 60 0 0 1 60 2Z' +
  'M57 216a45 45 0 1 0 90 0a45 45 0 1 0-90 0Z' +
  'M206 216a45 45 0 1 0 90 0a45 45 0 1 0-90 0Z' +
  'M355 216a45 45 0 1 0 90 0a45 45 0 1 0-90 0Z';
const LOGO_CHEVRON_BLEU = 'M439 0H550L724 216L550 432H439L613 216Z';
const LOGO_CHEVRON_VERT = 'M573 0H684L858 216L684 432H573L747 216Z';

export function Logo({ className }: { className?: string }) {
  const { nom, marque, sue } = useMarque();
  if (!sue) return <span aria-hidden="true" className={`inline-block ${className ?? ''}`} />;
  if (nom !== null) return <LogoAgence nom={nom} logo={marque?.logo ?? null} className={className} court />;
  return (
    <svg viewBox="0 0 858 432" className={className} xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Messaging Me">
      <path d={LOGO_BULLE} fill="#212551" fillRule="evenodd" />
      <path d={LOGO_CHEVRON_BLEU} fill="#009BFF" />
      <path d={LOGO_CHEVRON_VERT} fill="#17C74E" />
    </svg>
  );
}

/**
 * Le logo COMPLET (icône et nom), tel que la marque le fournit : le nom est dessiné dans la police du logo, pas
 * composé dans celle de la console. Un PNG à 120 px de haut, affiché bien plus petit, donc net sur un écran dense.
 */
export function LogoComplet({ className, nomCls }: { className?: string; nomCls?: string }) {
  const { nom, marque, sue } = useMarque();
  if (!sue) return <span aria-hidden="true" className={`inline-block ${className ?? ''}`} />;
  if (nom !== null) return <LogoAgence nom={nom} logo={marque?.logo ?? null} className={className} nomCls={nomCls} />;
  // eslint-disable-next-line @next/next/no-img-element -- un fichier de `public/`, sans transformation à faire
  return <img src="/messagingme-logo.png" alt="Messaging Me" width={1007} height={120} className={className} />;
}

/** Plus large que cela pour sa hauteur, un logo porte déjà le nom (le nôtre : 8 pour 1) : l'écrire à côté le dirait deux fois. */
const LOGO_LARGE = 2.5;

/**
 * Le logo d'une agence, jamais le nôtre : sans image, son nom (ou sa première lettre, là où seule l'icône tient). `nomCls` (l'en-tête
 * de la console) écrit le nom à côté d'un logo qui ne le porte pas : une image carrée seule ne dit pas chez qui on est.
 */
function LogoAgence({ nom, logo, className = '', court = false, nomCls }: { nom: string; logo: string | null; className?: string; court?: boolean; nomCls?: string }) {
  // `null` tant que l'image n'est pas lue : le nom n'apparaît pas pour disparaître ensuite.
  const [large, setLarge] = useState<boolean | null>(null);
  if (logo !== null) {
    return (
      <>
        {/* eslint-disable-next-line @next/next/no-img-element -- servi par l'API, sans transformation à faire */}
        <img src={logo} alt={nom} className={`max-w-[10rem] object-contain ${className}`}
          onLoad={(e) => setLarge(e.currentTarget.naturalWidth > LOGO_LARGE * e.currentTarget.naturalHeight)} />
        {nomCls !== undefined && large === false && (
          <span className={`min-w-0 max-w-[14rem] truncate text-base font-semibold text-ink-900 ${nomCls}`} title={nom} data-testid="nom-agence">{nom}</span>
        )}
      </>
    );
  }
  const forme = court ? 'aspect-square justify-center rounded-controle bg-brand-600 text-white' : 'text-ink-900';
  return (
    <span role="img" aria-label={nom} title={nom} className={`inline-flex items-center whitespace-nowrap text-base font-semibold leading-none ${forme} ${className}`}>
      {court ? nom.slice(0, 1).toUpperCase() : nom}
    </span>
  );
}
