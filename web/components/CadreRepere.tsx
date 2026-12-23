'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { LARGEUR_GUIDAGE_MIN } from '@/components/FlecheRepere';

/**
 * LE CADRE QUE LE CSM POSE AUTOUR D'UN BOUTON (lot 4 du CSM virtuel, livraison 4.4, outil `montrer`) : le même anneau que
 * la carte « Bien démarrer » (`GuideCompagnon`), autour de l'élément `[data-testid=…]`. L'élément peut n'apparaître
 * qu'après le chargement de l'écran ouvert : la mesure se relit toutes les 400 ms, au défilement et au redimensionnement.
 * Le cadre s'efface au clic de la personne sur l'élément, ou à son échéance (`jusqua`, posée par le panneau : le panneau
 * se remonte à chaque page, et le cadre ne doit pas repartir pour deux minutes à chaque fois) ; jamais un clic à sa place.
 * 🔴 UN ÉLÉMENT DANS UNE FENÊTRE (la fiche d'un contact, parité des deux CSM, lot 7) : la fenêtre (`Modale`, `z-[60]`) couvre
 * la page ET le panneau, donc tout ce que le panneau pose ; le cadre passe alors au-dessus d'elle, rendu sur le document.
 * Hors d'une fenêtre, il reste où il a toujours été.
 */
const RELECTURE_MS = 400;

/** L'élément d'un `data-testid`, présent dans la page, affiché ou non. */
const present = (testid: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(testid)}"]`);

/**
 * Déplie les volets repliés (des `<details>` fermés, la carte d'un outil de Tools > Intégrations) qui cachent l'élément.
 * Son ancre ne déplie un volet qu'au chargement de l'écran ; déjà ouvert, le routeur la change sans rien annoncer (parité
 * des deux CSM, lot 5).
 */
function deplierSesVolets(el: HTMLElement): void {
  for (let v = el.closest('details:not([open])'); v instanceof HTMLDetailsElement; v = el.closest('details:not([open])')) v.open = true;
}

/**
 * L'élément, s'il est AFFICHÉ. ⚠️ Pas sur la seule taille : Chromium mesure le contenu d'un volet replié comme s'il était
 * affiché (mesuré à l'e2e, 566 × 80 sous un volet fermé), et le cadre se posait sur du vide.
 */
function element(testid: string): HTMLElement | null {
  const el = present(testid);
  if (!el || (typeof el.checkVisibility === 'function' && !el.checkVisibility())) return null;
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
  /** L'élément est-il dans une fenêtre (`aria-modal`) ? Le cadre passe alors au-dessus d'elle. */
  const [dansUneFenetre, setDansUneFenetre] = useState(false);

  useEffect(() => {
    let premierVu = false;
    // 🔴 Le volet ne se déplie qu'à la PREMIÈRE apparition de l'élément : la personne qui le referme le garde fermé, et le
    // cadre s'efface avec ce qu'il cachait (relecture du lot 5 de la parité : il se rouvrait toutes les 400 ms).
    let deplie = false;
    const tic = () => {
      // Sous 1024 px, le panneau couvre la page : un cadre s'y poserait sur une zone cachée (relecture de la 4.4 b).
      const large = window.innerWidth >= LARGEUR_GUIDAGE_MIN;
      if (large && !deplie) {
        const vu = present(testid);
        if (vu !== null) {
          deplierSesVolets(vu);
          deplie = true;
        }
      }
      const el = large ? element(testid) : null;
      const r = el ? el.getBoundingClientRect() : null;
      setDansUneFenetre(el !== null && el.closest('[aria-modal="true"]') !== null);
      if (r !== null && !premierVu) {
        premierVu = true;
        // Essai 413 : la barre latérale suit le défilement. Centrer une de ses entrées faisait descendre la PAGE, sans rien
        // montrer de plus ; elle ne défile que si l'entrée est hors de vue.
        if (defiler) el!.scrollIntoView({ block: el!.closest('aside') === null ? 'center' : 'nearest', behavior: 'smooth' });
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
  const cadre = (
    <div aria-hidden="true" data-testid="csm-cadre" data-cible={testid}
      className={`pointer-events-none fixed ${dansUneFenetre ? 'z-[61]' : 'z-[45]'} animate-pulse rounded-controle ring-2 ring-brand-500 ring-offset-2`}
      style={{ top: boite.top, left: boite.left, width: boite.width, height: boite.height }} />
  );
  return dansUneFenetre ? createPortal(cadre, document.body) : cadre;
}
