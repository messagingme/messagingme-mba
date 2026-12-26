'use client';

import { useEffect, useRef, useState } from 'react';
import { Bouton } from '@/components/Bouton';
import { useT } from '@/lib/i18n';
import { useChezNous } from '@/lib/marque-contexte';
import { estTelephone } from '@/lib/conseil-ordinateur';
import { GARDER_APPLICATION_COURT } from '@/lib/questions-numero';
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
   * Business. Quatre étapes, relevées sur l'essai filmé de Julien (2026-12-22) : le message de Facebook mène droit à la
   * saisie, là où le menu « Plateforme Business » a déménagé ; et le retour au navigateur est l'étape qu'on oublie.
   */
  preparation: {
    titre: { fr: 'Avant de partir chez Meta : 4 étapes à retenir', en: 'Before you go to Meta: 4 steps to remember' },
    /** L'écran de Meta où l'on choisit son compte : la consigne suit la réponse donnée à « Avez-vous un compte Meta Business ? ». */
    compte: {
      oui: {
        titre: { fr: 'Choisissez votre compte Meta Business', en: 'Choose your Meta Business account' },
        texte: { fr: 'Prenez le vôtre dans la liste, n’en créez pas un nouveau.', en: 'Pick yours in the list, do not create a new one.' },
      },
      non: {
        titre: { fr: 'Créez votre compte Meta Business', en: 'Create your Meta Business account' },
        texte: {
          fr: 'Choisissez « Créer un portefeuille business », puis donnez le nom de votre entreprise.',
          en: 'Choose “Create a Business portfolio”, then enter your business name.',
        },
      },
      nsp: {
        titre: { fr: 'Votre compte Meta Business', en: 'Your Meta Business account' },
        texte: {
          fr: 'S’il est dans la liste, choisissez-le. Sinon, choisissez « Créer un portefeuille business ».',
          en: 'If it is in the list, choose it. If not, choose “Create a Business portfolio”.',
        },
      },
    },
    etapes: [
      {
        titre: { fr: 'Copiez le code', en: 'Copy the code' },
        texte: { fr: 'Meta affiche un code d’accès : touchez « Copier ».', en: 'Meta shows an access code: tap “Copy”.' },
      },
      {
        titre: { fr: 'Collez-le dans WhatsApp Business', en: 'Paste it in WhatsApp Business' },
        texte: {
          fr: 'Ouvrez le message de « Facebook Business », touchez « Connect », puis collez le code.',
          en: 'Open the message from “Facebook Business”, tap “Connect”, then paste the code.',
        },
      },
      {
        titre: { fr: 'Revenez ici, dans votre navigateur', en: 'Come back here, to your browser' },
        texte: {
          fr: 'Rien n’est relié sans cela. Allez jusqu’au bout chez Meta. À la fin, touchez le bouton bleu, pas « Ajouter un moyen de paiement ».',
          en: 'Nothing is connected without this. Go through Meta’s last screens. At the end, tap the blue button, not “Add payment method”.',
        },
      },
    ],
    film: {
      titre: { fr: 'Voir la vidéo', en: 'Watch the video' },
      texte: { fr: 'Les étapes filmées sur un téléphone, 1 min 25', en: 'The steps filmed on a phone, 1 min 25' },
    },
  },
  /** Sur la page du lien, l'adresse a perdu son jeton : le lien se redemande à l'IA, depuis l'ordinateur. `{ia}` : son nom. */
  texteLienNomme: {
    fr: 'Votre téléphone servira à scanner le code QR que Meta affichera. Ouverte sur ce téléphone, la fenêtre de Meta perd souvent le lien avec cette page quand vous passez dans WhatsApp Business, et la connexion ne va pas au bout. Demandez à {ia}, depuis votre ordinateur, un nouveau lien de connexion et ouvrez-le là, ou essayez quand même ici.',
    en: 'Your phone will be used to scan the QR code Meta shows. Opened on this phone, Meta’s window often loses its link with this page when you switch to WhatsApp Business, and the connection does not finish. From your computer, ask {ia} for a new connection link and open it there, or try here anyway.',
  },
  /** La même, quand le nom de l'IA n'est pas connu. */
  texteLien: {
    fr: 'Votre téléphone servira à scanner le code QR que Meta affichera. Ouverte sur ce téléphone, la fenêtre de Meta perd souvent le lien avec cette page quand vous passez dans WhatsApp Business, et la connexion ne va pas au bout. Demandez à votre IA, depuis votre ordinateur, un nouveau lien de connexion et ouvrez-le là, ou essayez quand même ici.',
    en: 'Your phone will be used to scan the QR code Meta shows. Opened on this phone, Meta’s window often loses its link with this page when you switch to WhatsApp Business, and the connection does not finish. From your computer, ask your AI for a new connection link and open it there, or try here anyway.',
  },
  /** La même, pour qui vient de la console d'une agence (`/brancher?retour=console`) : il n'a pas d'IA à qui redemander un lien. */
  texteConsole: {
    fr: 'Votre téléphone servira à scanner le code QR que Meta affichera. Ouverte sur ce téléphone, la fenêtre de Meta perd souvent le lien avec cette page quand vous passez dans WhatsApp Business, et la connexion ne va pas au bout. Ouvrez votre console sur votre ordinateur et recommencez-y la connexion, ou essayez quand même ici.',
    en: 'Your phone will be used to scan the QR code Meta shows. Opened on this phone, Meta’s window often loses its link with this page when you switch to WhatsApp Business, and the connection does not finish. Open your console on your computer and start the connection again there, or try here anyway.',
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
export function ConseilOrdinateur({ surLeLienDeClaude = false, ia = null, compteMeta = 'nsp', aPortee = true }: {
  surLeLienDeClaude?: boolean;
  /** Le nom de l'IA qui a donné le lien ; `null` : « votre IA ». */
  ia?: string | null;
  /** La réponse du tunnel à « Avez-vous un compte Meta Business ? » ; sans réponse, « je ne sais pas ». */
  compteMeta?: 'oui' | 'non' | 'nsp';
  /** La ligne de l'ordinateur. Fausse sous « l'installer d'abord » : un seul avertissement (Julien, 2026-12-17). */
  aPortee?: boolean;
}) {
  const t = useT();
  const chezNous = useChezNous();
  /** `null` : pas encore lu, rien ne s'affiche (la ligne de l'ordinateur clignoterait sur un téléphone). */
  const [telephone, setTelephone] = useState<boolean | null>(null);
  const [redirection, setRedirection] = useState(false);
  const [copie, setCopie] = useState(false);
  /** Lu dans l'adresse, comme la page (`venuDeLaConsole`, `web/app/brancher/page.tsx`). */
  const [venuDeLaConsole, setVenuDeLaConsole] = useState(false);
  const film = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    setTelephone(estTelephone(window));
    setRedirection(!surLeLienDeClaude && redirectionPossible());
    setVenuDeLaConsole(surLeLienDeClaude && new URLSearchParams(window.location.search).get('retour') === 'console');
  }, [surLeLienDeClaude]);
  if (telephone === null) return null;
  // Sur un ordinateur, ce qu'il faut sous la main avant d'ouvrir la fenêtre.
  if (!telephone) return aPortee ? <p data-testid="coexistence-a-portee" className="mb-2 text-sm text-ink-700">{t(GARDER_APPLICATION_COURT.aPortee.fr, GARDER_APPLICATION_COURT.aPortee.en)}</p> : null;
  if (redirection) {
    return (
      <div data-testid="preparation-code-acces" className="mb-4 rounded-carte bg-brand-600 p-4 text-sm text-white">
        <p className="text-base font-semibold">{t(CONSEIL_ORDINATEUR.preparation.titre.fr, CONSEIL_ORDINATEUR.preparation.titre.en)}</p>
        <ol className="mt-3 space-y-3">
          {[CONSEIL_ORDINATEUR.preparation.compte[compteMeta], ...CONSEIL_ORDINATEUR.preparation.etapes].map((e, i) => (
            <li key={e.titre.fr} className="flex gap-3">
              <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-sm font-bold text-brand-700">{i + 1}</span>
              <span>
                <span className="block font-semibold">{t(e.titre.fr, e.titre.en)}</span>
                <span className="mt-0.5 block text-brand-50">{t(e.texte.fr, e.texte.en)}</span>
              </span>
            </li>
          ))}
        </ol>
        {/* Replié : un film vertical déployé repousserait le bouton du départ hors de l'écran. Un vrai bouton, avec son
            rond de lecture (Julien, 2026-12-22) : une barre de texte ne disait pas qu'une vidéo s'ouvrait. Il la lance. Notre film montre
            notre nom : pas chez une agence. */}
        {chezNous && <details className="mt-4" onToggle={(e) => { if (e.currentTarget.open) void film.current?.play().catch(() => undefined); else film.current?.pause(); }}>
          <summary data-testid="voir-film-connexion" className="flex cursor-pointer list-none items-center gap-3 rounded-controle bg-white p-3 text-brand-700 shadow-mm-lg active:bg-brand-100 [&::-webkit-details-marker]:hidden">
            <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-600">
              <span className="ml-1 border-y-[10px] border-l-[16px] border-y-transparent border-l-white" />
            </span>
            <span>
              <span className="block text-base font-bold">{t(CONSEIL_ORDINATEUR.preparation.film.titre.fr, CONSEIL_ORDINATEUR.preparation.film.titre.en)}</span>
              <span className="block text-xs text-ink-700">{t(CONSEIL_ORDINATEUR.preparation.film.texte.fr, CONSEIL_ORDINATEUR.preparation.film.texte.en)}</span>
            </span>
          </summary>
          <video ref={film} data-testid="film-connexion-telephone" className="mt-2 w-full rounded-controle bg-black" controls muted playsInline preload="none"
            src={t('/films/connecter-telephone.mp4', '/films/connecter-telephone.en.mp4')}
            poster={t('/films/connecter-telephone.webp', '/films/connecter-telephone.en.webp')} />
        </details>}
      </div>
    );
  }
  const copier = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopie(true); } catch { setCopie(false); }
  };
  return (
    <div data-testid="conseil-ordinateur" className="mb-4 rounded-carte border border-alerte-200 bg-alerte-50 p-4 text-sm text-ink-900">
      <p className="font-semibold">{t(CONSEIL_ORDINATEUR.titre.fr, CONSEIL_ORDINATEUR.titre.en)}</p>
      <p className="mt-1 text-ink-700">{venuDeLaConsole ? t(CONSEIL_ORDINATEUR.texteConsole.fr, CONSEIL_ORDINATEUR.texteConsole.en)
        : surLeLienDeClaude && ia ? t(CONSEIL_ORDINATEUR.texteLienNomme.fr, CONSEIL_ORDINATEUR.texteLienNomme.en).replace('{ia}', ia)
        : surLeLienDeClaude ? t(CONSEIL_ORDINATEUR.texteLien.fr, CONSEIL_ORDINATEUR.texteLien.en) : t(CONSEIL_ORDINATEUR.texte.fr, CONSEIL_ORDINATEUR.texte.en)}</p>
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
