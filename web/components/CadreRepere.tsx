'use client';

import { useEffect, useState } from 'react';
import { LARGEUR_GUIDAGE_MIN } from '@/components/FlecheRepere';

/**
 * LE CADRE QUE LE CSM POSE AUTOUR D'UN BOUTON (lot 4 du CSM virtuel, livraison 4.4, outil `montrer`) : le même anneau que
 * la carte « Bien démarrer » (`GuideCompagnon`), autour de l'élément `[data-testid=…]`. L'élément peut n'apparaître
 * qu'après le chargement de l'écran ouvert : la mesure se relit toutes les 400 ms, au défilement et au redimensionnement.
 * Le cadre s'efface au clic de la personne sur l'élément, ou à son échéance (`jusqua`, posée par le panneau : le panneau
 * se remonte à chaque page, et le cadre ne doit pas repartir pour deux minutes à chaque fois) ; jamais un clic à sa place.
 */
const RELECTURE_MS = 400;

function element(testid: string): HTMLElement | null {
  const el = document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(testid)}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
}

/**
 * `defiler` : le cadre fait défiler la page jusqu'à son élément à sa première apparition (le premier d'un message qui en
 * entoure plusieurs, essai 371 ; deux défilements se disputeraient l'écran). `onFini` reçoit le `testid` du cadre servi.
 */
export function CadreRepere({ testid, jusqua, defiler = true, onFini }: {
  testid: string; jusqua: number; defiler?: boolean; onFini: (testid: string) => void;
}) {
  const [boite, setBoite] = useState<DOMRect | null>(null);

  useEffect(() => {
    let premierVu = false;
    const tic = () => {
      // Sous 1024 px, le panneau couvre la page : un cadre s'y poserait sur une zone cachée (relecture de la 4.4 b).
      const el = window.innerWidth >= LARGEUR_GUIDAGE_MIN ? element(testid) : null;
      const r = el ? el.getBoundingClientRect() : null;
      if (r !== null && !premierVu) {
        premierVu = true;
        if (defiler) el!.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      setBoite((b) => (r === null ? null : b && b.top === r.top && b.left === r.left && b.width === r.width && b.height === r.height ? b : r));
    };
    tic();
    const minuteur = window.setInterval(tic, RELECTURE_MS);
    const fin = window.setTimeout(() => onFini(testid), Math.max(0, jusqua - Date.now()));
    // Le clic de la personne sur l'élément (écouté en capture, avant qu'il ne navigue) : le cadre a servi.
    const auClic = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest(`[data-testid="${CSS.escape(testid)}"]`)) onFini(testid);
    };
    document.addEventListener('click', auClic, true);
    window.addEventListener('scroll', tic, true);
    window.addEventListener('resize', tic);
    return () => {
      window.clearInterval(minuteur);
      window.clearTimeout(fin);
      document.removeEventListener('click', auClic, true);
      window.removeEventListener('scroll', tic, true);
      window.removeEventListener('resize', tic);
    };
  }, [testid, jusqua, defiler, onFini]);

  if (boite === null) return null;
  return (
    <div aria-hidden="true" data-testid="csm-cadre" data-cible={testid}
      className="pointer-events-none fixed z-[45] animate-pulse rounded-controle ring-2 ring-brand-500 ring-offset-2"
      style={{ top: boite.top, left: boite.left, width: boite.width, height: boite.height }} />
  );
}
