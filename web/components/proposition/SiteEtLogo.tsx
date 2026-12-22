'use client';

import { useEffect, useRef, useState } from 'react';
import { Bouton, classesBouton } from '@/components/Bouton';
import { BoutonConfirme } from '@/components/Confirmation';
import { MbaNotice } from '@/components/MbaNotice';
import {
  chercherLogoProposition, deposerLogoProposition, lireLogoProposition, retirerLogoProposition, type PageProposition,
} from '@/lib/api/propositions';
import { useT } from '@/lib/i18n';
import { fileToDataUrl } from '@/lib/image';
import { LOGO_MAX } from '@/lib/partage/proposition';
import { BoutonFichier, ChampTexte, useGeste } from './commun';

/**
 * LE SITE D'UNE ENTREPRISE, ET LE LOGO QU'ON Y TROUVE. Quitter le site qu'on vient de taper le cherche, tant que la page n'en a
 * pas. Il se range aussitôt, à part du formulaire : ni « Enregistrer » ni la version de la page ne s'en mêlent.
 */
export function SiteEtLogo({ jeton, page, site, onSite, onPerdue }: {
  jeton: string; page: PageProposition; site: string; onSite: (site: string) => void; onPerdue: () => void;
}) {
  const t = useT();
  const { enCours, refus, faire } = useGeste(onPerdue);
  const [logo, setLogo] = useState(page.logo);
  /** `undefined` : il se charge. `null` : il ne se lit pas. */
  const [image, setImage] = useState<string | null | undefined>(undefined);
  const [lourd, setLourd] = useState(false);
  const dernierSite = useRef(site.trim());

  useEffect(() => {
    if (!logo) return undefined;
    let vivant = true;
    let adresse: string | null = null;
    setImage(undefined);
    lireLogoProposition(jeton, page.id)
      .then((fichier) => { if (vivant) { adresse = URL.createObjectURL(fichier); setImage(adresse); } })
      .catch(() => { if (vivant) setImage(null); });
    return () => { vivant = false; if (adresse) URL.revokeObjectURL(adresse); };
  }, [jeton, page.id, logo]);

  const geste = async (appel: () => Promise<{ page: PageProposition }>) => {
    setLourd(false);
    const r = await faire(appel);
    if (r) setLogo(r.page.logo);
  };
  const chercher = () => {
    dernierSite.current = site.trim();
    return geste(() => chercherLogoProposition(jeton, page.id, site));
  };
  const deposer = (fichier: File) => {
    if (fichier.size > LOGO_MAX) { setLourd(true); return; }
    void geste(async () => deposerLogoProposition(jeton, page.id, await fileToDataUrl(fichier)));
  };

  return (
    <div className="space-y-3">
      <ChampTexte
        libelle={t('Site web', 'Website')} valeur={site} max={300} testid="proposition-site" exemple="www.exemple.fr" onValeur={onSite}
        onSortie={() => { if (logo === null && site.trim() !== '' && site.trim() !== dernierSite.current) void chercher(); }}
      />
      {logo !== undefined && (
        <div className="space-y-3 rounded-controle border border-ink-200 p-3" data-testid="proposition-logo">
          <div className="flex h-16 items-center justify-center text-xs text-ink-500">
            {enCours ? t('Un instant…', 'One moment…')
              : logo === null ? t('Pas encore de logo : la page montre le nom de l’entreprise.', 'No logo yet: the page shows the company name.')
                : image === null ? t('Le logo ne se lit pas pour l’instant.', 'The logo cannot be read right now.')
                  // eslint-disable-next-line @next/next/no-img-element
                  : image && <img src={image} alt={t(`Le logo de ${page.entreprise}`, `The ${page.entreprise} logo`)} className="max-h-16 max-w-full object-contain" />}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Bouton
              type="button" variante="secondaire" taille="petite" disabled={enCours || site.trim() === ''} data-testid="proposition-logo-chercher"
              onClick={() => { void chercher(); }}
            >
              {t('Chercher sur le site', 'Find on the website')}
            </Bouton>
            <BoutonFichier accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif" enCours={enCours} testid="proposition-logo-fichier" onFichiers={([f]) => { if (f) deposer(f); }}>
              {t('Déposer une image', 'Upload an image')}
            </BoutonFichier>
            {logo && (
              <BoutonConfirme
                question={t('Retirer le logo ?', 'Remove the logo?')} className={classesBouton('discret', 'petite')} disabled={enCours} testId="proposition-logo-retirer"
                onConfirme={() => { void geste(() => retirerLogoProposition(jeton, page.id)); }}
              >
                {t('Retirer', 'Remove')}
              </BoutonConfirme>
            )}
          </div>
          {lourd && <MbaNotice kind="error">{t('Ce logo est trop lourd : 300 Ko au plus.', 'This logo is too heavy: 300 KB at most.')}</MbaNotice>}
          {refus && <MbaNotice kind="error">{refus.texte}</MbaNotice>}
          <p className="text-xs leading-relaxed text-ink-500">
            {t('Le logo se change tout de suite, sans « Enregistrer ». Le client le voit en haut de sa page.', 'The logo changes right away, without “Save”. The customer sees it at the top of the page.')}
          </p>
        </div>
      )}
    </div>
  );
}
