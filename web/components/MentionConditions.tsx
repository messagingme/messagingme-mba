'use client';

import { useT } from '@/lib/i18n';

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
 * 🔴 Un bouton qui appelle `accepterEnEntrant` porte TOUJOURS cette ligne : elle est la seule à dire ce que le clic accepte. Elle
 * est entière pour tout le monde, d'abord pour qui avait refusé les cookies sur la vitrine : son clic l'emporte sur ce refus.
 *
 * `espaceNeuf` (la page de connexion) : on y vient surtout pour entrer chez soi, la ligne ne s'adresse donc qu'à qui n'a pas
 * encore d'espace.
 */
export function MentionConditions({ espaceNeuf = false }: { espaceNeuf?: boolean }) {
  const t = useT();
  const liens = [
    [CONDITIONS, t('Conditions', 'Terms')],
    [POLITIQUE_DE_CONFIDENTIALITE, t('Confidentialité', 'Privacy')],
    [POLITIQUE_DE_COOKIES, t('Cookies', 'Cookies')],
  ] as const;
  return (
    <p className="text-center text-xs text-ink-500" data-testid="mention-conditions">
      {espaceNeuf && <>{t('Pas encore d’espace ? Ce bouton en crée un.', 'No workspace yet? This button creates one.')}{' '}</>}
      {t('En continuant, vous acceptez nos conditions d’utilisation et les cookies de Google et Meta.', 'By continuing, you agree to our terms of use and to Google and Meta cookies.')}
      <span className="mt-1 flex justify-center gap-3">
        {liens.map(([adresse, nom]) => (
          <a key={adresse[0]} href={t(...adresse)} target="_blank" rel="noopener noreferrer" className={LIEN}>{nom}</a>
        ))}
      </span>
    </p>
  );
}
