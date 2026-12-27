'use client';

import { useEffect, useState } from 'react';
import { libelleDuBoutonMeta } from '@/components/BoutonFenetreMeta';
import type { ApiConnexionNumero } from '@/lib/api/connexion-numero';
import type { ConnexionNumero } from '@/lib/connexion-numero';
import { useT } from '@/lib/i18n';

/** L'annonce de Meta n'est dite que deux minutes après elle : la page restée ouverte la relit sans que la personne recharge. */
const RELIRE_MS = 30_000;

/**
 * L'espace a-t-il fini chez Meta sans que rien ne soit relié ici (`EtatConnexion.finiChezMeta`) ? `lire` : rien n'est relié et
 * aucune fenêtre de CETTE page n'est en cours. Relu à la fermeture de la fenêtre, puis toutes les trente secondes. Une API plus
 * ancienne n'a pas le champ, une lecture en échec ne dit rien : l'encadré ne se montre pas.
 */
export function useFiniChezMeta(tenantId: string, api: Pick<ApiConnexionNumero, 'etat'>, lire: boolean): boolean {
  const [fini, setFini] = useState(false);
  useEffect(() => {
    if (!lire) return undefined;
    let vivant = true;
    const relire = () => {
      api.etat().then((r) => { if (vivant) setFini(r.etat.finiChezMeta !== undefined); }).catch(() => {});
    };
    relire();
    const minuterie = setInterval(relire, RELIRE_MS);
    return () => { vivant = false; clearInterval(minuterie); };
    // `api` change d'identité à chaque rendu de la page : l'espace suffit à dire qu'il faut relire.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, lire]);
  return lire && fini;
}

/**
 * TOUT EST FAIT CHEZ META, IL RESTE UN BOUTON : au-dessus du bouton qui ouvre la fenêtre, avec le libellé que ce bouton porte à
 * cet instant. `aFaire` absent : aucun bouton n'est encore à l'écran, les questions y mènent.
 */
export function FiniChezMeta({ connexion, aFaire }: {
  connexion: Pick<ConnexionNumero, 'busy' | 'validation' | 'error' | 'erreurMeta' | 'contactPerdu'>;
  aFaire?: { readonly fr: string; readonly en: string };
}) {
  const t = useT();
  const libelle = aFaire && libelleDuBoutonMeta(connexion, aFaire);
  return (
    <div data-testid="fini-chez-meta" role="status" className="mb-4 rounded-carte border-2 border-brand-500 bg-brand-50 p-4 text-sm text-ink-900">
      <p className="font-semibold">{t('Tout est fait du côté de Meta.', 'Everything is done on Meta’s side.')}</p>
      <p className="mt-1 text-ink-700">
        {libelle
          ? t(
            'Il reste à toucher « {bouton} » pour terminer : Meta reprend en général ce que vous avez déjà rempli.',
            'You only need to tap “{bouton}” to finish: Meta usually picks up what you have already filled in.',
          ).replace('{bouton}', t(libelle.fr, libelle.en))
          : t(
            'Il reste à rouvrir la fenêtre de Meta pour terminer : répondez aux questions comme la première fois, le bouton s’affichera dessous. Meta reprend en général ce que vous avez déjà rempli.',
            'You only need to reopen the Meta window to finish: answer the questions as you did the first time, and the button will appear below. Meta usually picks up what you have already filled in.',
          )}
      </p>
    </div>
  );
}
