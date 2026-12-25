'use client';

import { useT } from '@/lib/i18n';
import { Icone } from '@/components/Icone';
import { LogoWhatsApp } from '@/components/LogosCanaux';
import type { PositionWidget, ReglageDuChat } from '@/lib/partage/widgets';

/** Un texte lisible sur la couleur du client, claire ou foncée : le calcul du panneau lui-même (`src/chat-site/panneau.client.js`). */
function encreSur(couleur: string): string {
  const [r = 0, v = 0, b = 0] = [1, 3, 5].map((i) => parseInt(couleur.slice(i, i + 2), 16));
  return r * 0.299 + v * 0.587 + b * 0.114 > 140 ? '#111827' : '#ffffff';
}

/**
 * L'APERÇU DE LA BULLE, sur une page de site esquissée : ce que le visiteur verra dans le coin de l'écran.
 *
 * Il suit la MISE EN PAGE du script servi (`src/widgets/script.ts`) : la pastille (avatar et libellé) à côté de la
 * bulle, du côté opposé au bord ; « Propulsé par … » sous la bulle, ou au-dessus quand elle est en haut.
 * Ce n'est pas le script lui-même : il s'exécute dans un Shadow DOM sur la page du client, et le monter ici
 * poserait une vraie bulle par-dessus la console.
 *
 * La couleur se pose par `style.backgroundColor`, comme dans le script, et jamais par une classe : une classe
 * calculée n'est pas vue par Tailwind, donc absente du CSS produit (`lib/ui.ts`, `DOT_HEX`).
 */
export function WidgetApercu({ couleur, position, libelle, avatarUrl, badge, grisee = false, chat = null }: {
  couleur: string;
  position: PositionWidget;
  libelle: string | null;
  avatarUrl: string | null;
  /** Le nom écrit sous la bulle ; `null` : aucun. */
  badge: string | null;
  /** La bulle d'un espace sans numéro relié : grise, sans pastille, comme le script la sert. */
  grisee?: boolean;
  /** Le chat que la bulle ouvre sur le site, montré ouvert ; `null` : elle ouvre WhatsApp. */
  chat?: ReglageDuChat | null;
}) {
  const t = useT();
  const haut = position.startsWith('haut');
  const gauche = position.endsWith('gauche');
  const coin = `${haut ? 'top-4' : 'bottom-4'} ${gauche ? 'left-4' : 'right-4'}`;
  const pastille = !grisee && (libelle !== null || avatarUrl !== null);

  return (
    <div
      className={`relative overflow-hidden rounded-carte border border-ink-200 bg-ink-50 ${chat ? 'h-[30rem]' : 'h-72'}`}
      aria-label={t('Aperçu de la bulle sur un site', 'Preview of the bubble on a website')}
      data-testid="widget-apercu"
    >
      {/* Une page de site, esquissée : de quoi situer la bulle, rien à lire. */}
      <div className="space-y-2 p-5" aria-hidden="true">
        <div className="h-3 w-1/3 rounded-controle bg-ink-200" />
        <div className="h-2 w-2/3 rounded-controle bg-ink-100" />
        <div className="h-2 w-1/2 rounded-controle bg-ink-100" />
        <div className="h-2 w-3/5 rounded-controle bg-ink-100" />
      </div>
      <div className={`absolute ${coin} flex ${haut ? 'flex-col-reverse' : 'flex-col'} ${gauche ? 'items-start' : 'items-end'} gap-2`}>
        {chat && (
          <div className="w-64 max-w-full overflow-hidden rounded-carte border border-ink-200 bg-white text-sm text-ink-900 shadow-mm-sm" data-testid="widget-apercu-chat">
            <p className="truncate px-3 py-2.5 font-semibold" style={{ backgroundColor: couleur, color: encreSur(couleur) }}>{chat.nom ?? 'Chat'}</p>
            {chat.whatsapp && (
              <p className="m-2 flex items-center justify-center gap-2 rounded-carte border border-[#25D366] px-3 py-1.5 font-semibold">
                <LogoWhatsApp className="h-5 w-5 shrink-0" />
                {t('Continuer sur WhatsApp', 'Continue on WhatsApp')}
              </p>
            )}
            <div className="max-h-56 space-y-1.5 overflow-y-auto bg-ink-50 p-3">
              <p className="w-fit max-w-full whitespace-pre-wrap break-words rounded-carte border border-ink-200 bg-white px-3 py-2">
                {chat.accueil ?? t('Bonjour, comment pouvons-nous vous aider ?', 'Hello, how can we help you?')}
              </p>
              {chat.phrases.map((p, i) => (
                <p key={i} className="break-words rounded-carte border border-ink-300 bg-white px-3 py-1.5 text-center">{p}</p>
              ))}
            </div>
            <p className="border-t border-ink-100 px-3 py-2 text-ink-500">{t('Écrire un message', 'Write a message')}</p>
          </div>
        )}
        <div className={`flex items-center gap-2.5 ${gauche ? 'flex-row-reverse' : ''}`}>
          {pastille && (
            <span className="flex max-w-[15rem] items-center gap-2 rounded-full bg-white px-3 py-1.5 text-sm text-ink-900 shadow-mm-sm" data-testid="widget-apercu-pastille">
              {avatarUrl !== null && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarUrl} alt="" className="h-7 w-7 rounded-full object-cover" />
              )}
              {libelle !== null && <span className="truncate">{libelle}</span>}
            </span>
          )}
          <span
            className={`flex h-14 w-14 items-center justify-center rounded-full shadow-mm-sm${grisee ? ' bg-ink-300 opacity-60' : ''}`}
            style={grisee ? undefined : { backgroundColor: couleur }}
            data-testid="widget-apercu-bulle"
          >
            <Icone nom="message" taille="grande" className="text-white" />
          </span>
        </div>
        {badge !== null && !grisee && <p className="text-xs text-ink-500">{t(`Propulsé par ${badge}`, `Powered by ${badge}`)}</p>}
      </div>
    </div>
  );
}
