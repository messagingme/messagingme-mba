'use client';

import { useT } from '@/lib/i18n';
import { aDejaRefuse, useChoixMesure } from '@/lib/mesure';

const LIEN = 'underline underline-offset-2 hover:text-ink-900';

const CONDITIONS: readonly [string, string] = [
  'https://www.messagingme.fr/conditions-d-utilisation/',
  'https://www.messagingme.fr/en/conditions-d-utilisation/',
];
/** Les politiques de messagingme.fr (français, anglais) : cette ligne, la page d'autorisation et « Gérer les cookies » les citent. */
export const POLITIQUE_DE_CONFIDENTIALITE: readonly [string, string] = [
  'https://www.messagingme.fr/politique-de-confidentialite-messaging-me/',
  'https://www.messagingme.fr/en/politique-de-confidentialite-messaging-me/',
];
export const POLITIQUE_DE_COOKIES: readonly [string, string] = [
  'https://www.messagingme.fr/politique-de-cookies-ue-messaging-me/',
  'https://www.messagingme.fr/en/politique-de-cookies-ue-messaging-me/',
];

/**
 * TOUT CE QU'ON DEMANDE À QUI CRÉE SON ESPACE, EN UNE LIGNE SOUS LE BOUTON (Julien, 2026-12-23) : le clic vaut accord, cookies de
 * Google et Meta compris (`accepterEnEntrant`, `lib/mesure.ts`). Ni case, ni barre : elles se répétaient sur trois écrans.
 * 🔴 Un bouton qui appelle `accepterEnEntrant` porte TOUJOURS cette ligne : elle est la seule à dire ce que le clic accepte. À
 * qui a refusé les cookies sur la vitrine, elle ne parle que des conditions, et le clic ne change pas son refus.
 */
export function MentionConditions() {
  const t = useT();
  // Lu pour suivre un choix fait sur cette page ; le premier rendu, identique au serveur, dit la phrase entière.
  const sansCookies = useChoixMesure() !== undefined && aDejaRefuse();
  const liens = [
    [CONDITIONS, t('Conditions', 'Terms')],
    [POLITIQUE_DE_CONFIDENTIALITE, t('Confidentialité', 'Privacy')],
    ...(sansCookies ? [] : [[POLITIQUE_DE_COOKIES, t('Cookies', 'Cookies')] as const]),
  ] as const;
  return (
    <p className="text-center text-xs text-ink-500" data-testid="mention-conditions">
      {sansCookies
        ? t('En continuant, vous acceptez nos conditions d’utilisation.', 'By continuing, you agree to our terms of use.')
        : t('En continuant, vous acceptez nos conditions d’utilisation et les cookies de Google et Meta.', 'By continuing, you agree to our terms of use and to Google and Meta cookies.')}
      <span className="mt-1 flex justify-center gap-3">
        {liens.map(([adresse, nom]) => (
          <a key={adresse[0]} href={t(...adresse)} target="_blank" rel="noopener noreferrer" className={LIEN}>{nom}</a>
        ))}
      </span>
    </p>
  );
}
