'use client';

import { classesBouton } from '@/components/Bouton';
import { Icone } from '@/components/Icone';
import { useT } from '@/lib/i18n';
import { GESTIONNAIRE_WHATSAPP } from '@/lib/partage/etapes-meta';
import { RAPPEL_CARTE } from '@/lib/questions-numero';

/**
 * CE QU'IL VOUS RESTE À FAIRE : UN MOYEN DE PAIEMENT (Julien, 2026-12-17, conception
 * `docs/superpowers/specs/2026-12-17-tunnel-numero-accompagne-design.md`, § 7.2) : en Free, le tunnel ne parle plus de la
 * carte avant la connexion (« de toute façon il va devoir mettre la CB, pas la peine de lui en parler à ce moment-là ») ;
 * il le dit une fois le numéro connecté, pour tout numéro que la ligne de crédit ne paie pas, aux mots de Julien (son titre,
 * et pour un numéro qui garde l'application, « les messages que vous enverrez via l'app seront toujours gratuits »).
 *
 * PRATICO PRATIQUE (Julien, le même jour, devant l'écran : « arrête de baratiner », « un bouton qui pointe vers le bon
 * endroit du Business Meta ») : une phrase, le bouton « Mettre un moyen de paiement » qui ouvre le Gestionnaire WhatsApp
 * de Meta, et la suite chez Meta en une ligne, plus la liste de cinq étapes. Le serveur ne peut pas savoir si la carte
 * est posée (`primary_funding_id` est réservé aux BSP) : le rappel reste, il ne se coche pas.
 */
export function RappelCarteMeta({ avecApplication }: {
  /** Le numéro garde l'application WhatsApp Business (coexistence) : ce qu'on y tape reste gratuit, la page le dit. */
  avecApplication: boolean;
}) {
  const t = useT();
  return (
    <div data-testid="rappel-carte-meta" className="mt-6 rounded-carte border-2 border-alerte-200 bg-alerte-50 p-5">
      <div className="text-base font-semibold text-ink-900">{t(RAPPEL_CARTE.titre.fr, RAPPEL_CARTE.titre.en)}</div>
      <p className="mt-1 text-sm text-ink-700">{t(RAPPEL_CARTE.sansCarte.fr, RAPPEL_CARTE.sansCarte.en)}</p>
      {avecApplication && (
        <p className="mt-2 text-sm font-semibold text-ink-900" data-testid="rappel-carte-meta-application">
          {t(RAPPEL_CARTE.application.fr, RAPPEL_CARTE.application.en)}
        </p>
      )}
      <a
        href={GESTIONNAIRE_WHATSAPP}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="rappel-carte-meta-bouton"
        className={classesBouton('principal', 'normale', 'mt-4 gap-2')}
      >
        {t(RAPPEL_CARTE.bouton.fr, RAPPEL_CARTE.bouton.en)}
        <Icone nom="lien" taille="petite" />
      </a>
      <p className="mt-3 text-sm text-ink-700" data-testid="rappel-carte-meta-chemin">{t(RAPPEL_CARTE.chemin.fr, RAPPEL_CARTE.chemin.en)}</p>
    </div>
  );
}
