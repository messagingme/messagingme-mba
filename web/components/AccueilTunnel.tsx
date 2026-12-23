'use client';

import { Mascotte } from '@/components/Mascotte';
import { useT } from '@/lib/i18n';

/**
 * LE PREMIER BONJOUR DE LA CONSOLE (Julien, 2026-12-23 : « faut rendre le truc moins austère », « en haut, welcome, avec une
 * émoji stylisée genre salut », « le logo tête qui parle ») : la mascotte et sa main qui salue, en tête du tunnel, au seul
 * écran du choix de la formule. Une phrase, qui remplace là le texte d'introduction de la page ; pas au
 * téléphone, où elle repousserait les formules plus bas.
 *
 * ⚠️ Il nomme Messaging Me : il ne se montre qu'à un client direct (`formuleAChoisir` écarte les espaces d'une agence).
 */
export function AccueilTunnel() {
  const t = useT();
  return (
    <div data-testid="accueil-tunnel" className="mb-4 flex items-center gap-4 sm:gap-6">
      <Mascotte etat="accueil" taille={104} suitLeCurseur className="max-sm:w-16" />
      <div className="min-w-0">
        <p className="text-balance text-xl font-bold leading-tight tracking-tight text-ink-900 sm:text-3xl">
          {t('Bienvenue sur Messaging Me', 'Welcome to Messaging Me')}{' '}
          <span aria-hidden="true" className="main-qui-salue">👋</span>
        </p>
        <p className="mt-1.5 max-w-prose text-base text-ink-500 max-sm:hidden">
          {t('On branche votre WhatsApp ensemble, étape par étape.', 'Let’s connect your WhatsApp together, step by step.')}
        </p>
      </div>
    </div>
  );
}
