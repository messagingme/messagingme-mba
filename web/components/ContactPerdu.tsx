'use client';

import { Bouton } from '@/components/Bouton';
import { useT } from '@/lib/i18n';
import type { ConnexionNumero } from '@/lib/connexion-numero';

/**
 * LA FENÊTRE DE META A PERDU LE CONTACT AVEC LA PAGE (`issueSansCode`, `@/lib/message-es`) : elle a rendu sans code et
 * sans annoncer de fermeture, souvent pendant que le client la remplit encore. On ne dit plus « annulée » : on dit de la
 * terminer, puis de reprendre, et Meta, qui reconnaît ce qui est déjà fait, ne redemande que la confirmation. Avant, le
 * client finissait son parcours pour rien, puis redémarrait son navigateur (retour d'un utilisateur, 2026-12-15).
 * Partagé par les écrans qui ouvrent la fenêtre, comme `AideErreurMeta`.
 */
export function ContactPerdu({ connexion, avantDeReprendre }: {
  connexion: Pick<ConnexionNumero, 'contactPerdu' | 'busy' | 'reprendre'>;
  /** Ce que l'écran remet à zéro avant de rouvrir, comme son propre bouton (le code de vérification affiché du parcours). */
  avantDeReprendre?: () => void;
}) {
  const t = useT();
  if (!connexion.contactPerdu) return null;
  return (
    <div data-testid="contact-perdu" role="status" className="mt-4 rounded-carte border border-alerte-200 bg-alerte-50 p-4 text-sm text-ink-900">
      <p className="font-semibold">
        {t('La fenêtre de Meta ne nous a pas encore rendu la main.', 'Meta’s window has not handed back to us yet.')}
      </p>
      <p className="mt-1 text-ink-700">
        {t(
          'Si elle est encore ouverte, allez au bout, puis cliquez sur « Reprendre la connexion » : Meta reconnaît ce qui est déjà fait et ne vous demande que la confirmation. Inutile de redémarrer votre navigateur.',
          'If it is still open, finish it, then click “Resume the connection”: Meta recognises what is already done and only asks you to confirm. No need to restart your browser.',
        )}
      </p>
      <p className="mt-1 text-ink-700">
        {t('Si vous l’avez fermée vous-même, reprenez quand vous voulez.', 'If you closed it yourself, resume whenever you like.')}
      </p>
      <Bouton type="button" className="mt-3" enCours={connexion.busy} disabled={connexion.busy} onClick={() => { avantDeReprendre?.(); connexion.reprendre(); }} data-testid="reprendre-connexion">
        {t('Reprendre la connexion', 'Resume the connection')}
      </Bouton>
    </div>
  );
}
