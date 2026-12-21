'use client';

import { useEffect, useState } from 'react';
import { Bouton } from '@/components/Bouton';
import { useT } from '@/lib/i18n';
import { estTelephone } from '@/lib/conseil-ordinateur';
import { redirectionPossible } from '@/lib/connexion-numero';

/** Le conseil, écrit une fois : l'e2e le cherche par son `data-testid`, le texte peut vivre. */
export const CONSEIL_ORDINATEUR = {
  titre: { fr: 'Faites cette étape depuis un ordinateur', en: 'Do this step from a computer' },
  texte: {
    fr: 'Votre téléphone servira à scanner le code QR que Meta affichera. Ouverte sur ce téléphone, la fenêtre de Meta perd souvent le lien avec cette page quand vous passez dans WhatsApp Business, et la connexion ne va pas au bout. Ouvrez l’adresse de cette page sur un ordinateur, ou essayez quand même ici.',
    en: 'Your phone will be used to scan the QR code Meta shows. Opened on this phone, Meta’s window often loses its link with this page when you switch to WhatsApp Business, and the connection does not finish. Open this page’s address on a computer, or try here anyway.',
  },
  /**
   * Sur téléphone, par la redirection (2026-12-21) : plus besoin d'ordinateur, mais le code d'accès se tape dans WhatsApp
   * Business. Le client ne « garde » aucun onglet : il revient à son navigateur.
   */
  preparation: {
    titre: { fr: 'À la fin, Meta vous montrera un code', en: 'At the end, Meta will show you a code' },
    texte: {
      fr: 'Ouvrez alors WhatsApp Business : Paramètres, Compte, Plateforme Business, et saisissez le code. Puis revenez dans votre navigateur pour terminer.',
      en: 'Then open WhatsApp Business: Settings, Account, Business Platform, and enter the code. Then come back to your browser to finish.',
    },
  },
  /** Sur la page du lien de Claude, l'adresse a perdu son jeton : le lien se redemande, depuis l'ordinateur. */
  texteLien: {
    fr: 'Votre téléphone servira à scanner le code QR que Meta affichera. Ouverte sur ce téléphone, la fenêtre de Meta perd souvent le lien avec cette page quand vous passez dans WhatsApp Business, et la connexion ne va pas au bout. Demandez à Claude, depuis votre ordinateur, un nouveau lien de connexion et ouvrez-le là, ou essayez quand même ici.',
    en: 'Your phone will be used to scan the QR code Meta shows. Opened on this phone, Meta’s window often loses its link with this page when you switch to WhatsApp Business, and the connection does not finish. From your computer, ask Claude for a new connection link and open it there, or try here anyway.',
  },
} as const;

/**
 * GARDER L'APPLICATION, C'EST SUR UN ORDINATEUR (plan `2026-12-17-tunnel-fenetre-meta.md`, lot D) : sur un téléphone, le
 * passage dans WhatsApp Business pour scanner coupe le lien entre la fenêtre de Meta et la page (f243gv et pvksg2, cinq et
 * trois « contacts perdus » le 2026-12-17). Le conseil ne bloque rien : le bouton de la fenêtre reste, pour qui veut
 * essayer. « Copier l'adresse » ne sert que dans la console (la session se reprend à la connexion) : la page du lien de
 * Claude efface son jeton de l'adresse, et l'adresse copiée mènerait l'ordinateur à « lien expiré » ; elle dit de redemander
 * le lien.
 */
export function ConseilOrdinateur({ surLeLienDeClaude = false }: { surLeLienDeClaude?: boolean }) {
  const t = useT();
  const [telephone, setTelephone] = useState(false);
  const [redirection, setRedirection] = useState(false);
  const [copie, setCopie] = useState(false);
  useEffect(() => { setTelephone(estTelephone(window)); setRedirection(!surLeLienDeClaude && redirectionPossible()); }, [surLeLienDeClaude]);
  if (!telephone) return null;
  if (redirection) {
    return (
      <div data-testid="preparation-code-acces" className="mb-4 rounded-carte border border-ink-100 bg-surface-subtle p-4 text-sm text-ink-900">
        <p className="font-semibold">{t(CONSEIL_ORDINATEUR.preparation.titre.fr, CONSEIL_ORDINATEUR.preparation.titre.en)}</p>
        <p className="mt-1 text-ink-700">{t(CONSEIL_ORDINATEUR.preparation.texte.fr, CONSEIL_ORDINATEUR.preparation.texte.en)}</p>
      </div>
    );
  }
  const copier = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopie(true); } catch { setCopie(false); }
  };
  return (
    <div data-testid="conseil-ordinateur" className="mb-4 rounded-carte border border-alerte-200 bg-alerte-50 p-4 text-sm text-ink-900">
      <p className="font-semibold">{t(CONSEIL_ORDINATEUR.titre.fr, CONSEIL_ORDINATEUR.titre.en)}</p>
      <p className="mt-1 text-ink-700">{surLeLienDeClaude ? t(CONSEIL_ORDINATEUR.texteLien.fr, CONSEIL_ORDINATEUR.texteLien.en) : t(CONSEIL_ORDINATEUR.texte.fr, CONSEIL_ORDINATEUR.texte.en)}</p>
      {!surLeLienDeClaude && (
        <div className="mt-3">
          <Bouton type="button" variante="secondaire" taille="petite" onClick={() => { void copier(); }} data-testid="copier-adresse-page">
            {copie ? t('Adresse copiée', 'Address copied') : t('Copier l’adresse de cette page', 'Copy this page’s address')}
          </Bouton>
        </div>
      )}
    </div>
  );
}
