'use client';

import { useEffect, useRef } from 'react';
import { EcrireSurWhatsApp } from '@/components/AideParWhatsApp';
import { Bouton } from '@/components/Bouton';
import { useT } from '@/lib/i18n';
import type { ConnexionNumero } from '@/lib/connexion-numero';

/**
 * LA FENÊTRE DE META A PERDU LE CONTACT AVEC LA PAGE (`issueSansCode`, `@/lib/message-es`) : elle a rendu sans code et
 * sans annoncer de fermeture, souvent pendant que le client la remplit encore. On ne dit plus « annulée » : on dit de la
 * terminer, puis de reprendre, et Meta, qui reconnaît ce qui est déjà fait, ne redemande que la confirmation. Avant, le
 * client finissait son parcours pour rien, puis redémarrait son navigateur (retour d'un utilisateur, 2026-12-15).
 * 🔴 LE MÊME ENCADRÉ SUIT UNE FERMETURE PAR LA CROIX (essai 377, 2026-12-15) : Meta n'annonce rien quand on ferme sa
 * fenêtre, la page ne distingue donc pas « fermée exprès » de « contact perdu ». Le texte convient aux deux, sans
 * supposer la fenêtre encore ouverte. Partagé par les écrans qui ouvrent la fenêtre, comme `AideErreurMeta`.
 *
 * 🔴 IL VIENT À L'ÉCRAN (Julien, 2026-12-17 : « il faut parfois scroller pour le voir apparaître en bas ») : posé sous le
 * parcours, il naissait hors de la vue sur une page longue. À son apparition, la page le centre ; son bouton suit le
 * titre, avant les explications.
 *
 * LA PAGE RETROUVÉE AVANT LA FIN (`pageRetrouvee`, téléphone, 2026-12-29) : le même encadré, sans parler de fenêtre perdue.
 * WhatsApp renvoie ici après le code : la personne a tout bien fait, il lui reste à finir chez Meta.
 */
export function ContactPerdu({ connexion, avantDeReprendre }: {
  /** `cfg` : notre numéro WhatsApp d'aide, que la configuration rend ; sans lui, l'encadré n'en montre aucun. */
  connexion: Pick<ConnexionNumero, 'cfg' | 'contactPerdu' | 'pageRetrouvee' | 'busy' | 'reprendre'>;
  /** Ce que l'écran remet à zéro avant de rouvrir, comme son propre bouton (le code de vérification affiché du parcours). */
  avantDeReprendre?: () => void;
}) {
  const t = useT();
  const cadre = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!connexion.contactPerdu) return;
    const sansAnimation = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    cadre.current?.scrollIntoView({ behavior: sansAnimation ? 'auto' : 'smooth', block: 'center' });
  }, [connexion.contactPerdu]);
  if (!connexion.contactPerdu) return null;
  return (
    <div ref={cadre} data-testid="contact-perdu" role="status" className="mt-4 rounded-carte border-2 border-alerte-200 bg-alerte-50 p-5 text-sm text-ink-900">
      <p className="text-base font-semibold">
        {connexion.pageRetrouvee
          ? t('Votre numéro n’est pas encore connecté : il reste à finir chez Meta.', 'Your number is not connected yet: you still need to finish at Meta.')
          : t('Nous n’avons pas reçu la fin de la fenêtre de Meta.', 'We did not receive the end of Meta’s window.')}
      </p>
      <Bouton type="button" variante="echec" className="mt-3" enCours={connexion.busy} disabled={connexion.busy} onClick={() => { avantDeReprendre?.(); connexion.reprendre(); }} data-testid="reprendre-connexion">
        {t('Reprendre la connexion', 'Resume the connection')}
      </Bouton>
      {connexion.pageRetrouvee ? (
        <p className="mt-3 text-ink-700">
          {t(
            'Si la fenêtre de Meta est encore ouverte, revenez dessus et allez jusqu’au bout. Sinon, touchez « Reprendre la connexion ».',
            'If Meta’s window is still open, go back to it and finish. If not, tap “Resume the connection”.',
          )}
        </p>
      ) : (<>
      <p className="mt-3 text-ink-700">
        {t(
          'Si elle est encore ouverte, allez au bout, puis cliquez sur « Reprendre la connexion » : Meta reconnaît ce qui est déjà fait et ne vous demande que la confirmation. Inutile de redémarrer votre navigateur.',
          'If it is still open, finish it, then click “Resume the connection”: Meta recognises what is already done and only asks you to confirm. No need to restart your browser.',
        )}
      </p>
      <p className="mt-1 text-ink-700">
        {t('Si vous l’avez fermée, cliquez sur « Reprendre la connexion » quand vous voulez recommencer.', 'If you closed it, click “Resume the connection” whenever you want to start again.')}
      </p>
      </>)}
      {connexion.cfg?.numeroAide && (
        <div data-testid="contact-perdu-aide" className="mt-3 border-t border-alerte-200 pt-3">
          <EcrireSurWhatsApp numero={connexion.cfg.numeroAide} connexion />
        </div>
      )}
    </div>
  );
}
