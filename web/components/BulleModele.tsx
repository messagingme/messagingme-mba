'use client';

import { useT } from '@/lib/i18n';
import type { ModeleRecu } from '@/lib/partage/contenu-modele';
import { Icone } from '@/components/Icone';
import { TexteMisEnForme } from '@/components/TexteMisEnForme';

/** Les libellés de ce que le contact pouvait toucher. 🔴 Jamais des liens : un clic d'ici compterait pour lui. */
function Boutons({ libelles }: { libelles: readonly string[] }) {
  if (libelles.length === 0) return null;
  return (
    <ul className="mt-1.5 flex flex-wrap gap-1">
      {libelles.map((l, i) => <li key={i} className="max-w-full rounded-controle border border-white/40 px-2 py-0.5 text-xs">{l}</li>)}
    </ul>
  );
}

/** Un modèle envoyé, tel que le contact l'a lu : son texte avec ses valeurs, son fichier, ses boutons. */
export function BulleModele({ modele }: { modele: ModeleRecu }) {
  const t = useT();
  const { fichier } = modele;
  return (
    <div data-testid="bulle-modele">
      {modele.nom && (
        <div className="mb-1 text-xs text-white/70">
          <Icone nom="modele" taille="petite" className="mr-1 inline align-[-0.15em]" />{t(`Template « ${modele.nom} »`, `Template "${modele.nom}"`)}
        </div>
      )}
      {fichier && (
        <div data-testid="bulle-modele-fichier" className="mb-1 flex items-center gap-1.5 rounded-controle bg-white/15 px-2 py-1 text-xs">
          <Icone nom={fichier.genre === 'document' ? 'modele' : fichier.genre} taille="petite" />
          <span className="min-w-0 break-words">
            {fichier.nom ?? (fichier.genre === 'video' ? t('Vidéo', 'Video') : fichier.genre === 'image' ? t('Image', 'Image') : t('Document', 'Document'))}
          </span>
        </div>
      )}
      {modele.titre && <div className="font-semibold">{modele.titre}</div>}
      <div className="whitespace-pre-wrap"><TexteMisEnForme texte={modele.texte} mono /></div>
      {modele.pied && <div className="mt-1 text-xs text-white/70">{modele.pied}</div>}
      <Boutons libelles={modele.boutons ?? []} />
      {(modele.cartes ?? []).map((c, i) => (
        <div key={i} className="mt-1.5 border-l-2 border-white/40 pl-2">
          <div className="whitespace-pre-wrap"><TexteMisEnForme texte={c.texte} mono /></div>
          <Boutons libelles={c.boutons} />
        </div>
      ))}
    </div>
  );
}
