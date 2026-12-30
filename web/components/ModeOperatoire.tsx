'use client';

import { Fragment, useState } from 'react';
import { EcrireSurWhatsApp } from '@/components/AideParWhatsApp';
import { Icone } from '@/components/Icone';
import { estTelephone } from '@/lib/conseil-ordinateur';
import { TOUJOURS_LA } from '@/lib/fenetre-meta';
import { useLocale, useT } from '@/lib/i18n';
import { useChezNous } from '@/lib/marque-contexte';
import { captureDe, MODE_OPERATOIRE, morceauxDeConsigne, NOM_DU_CAS, type CasModeOperatoire, type Repere } from '@/lib/partage/mode-operatoire';

/**
 * « DANS LA FENÊTRE DE META » (lot 3 du tunnel, spec § 9.2) : à côté de la fenêtre de Meta, chacun de ses écrans, dans
 * l'ordre, le geste en gras, la capture et ses repères. Ordinateur (1 024 px et plus) : fixé à gauche, sur toute la
 * hauteur, par-dessus la barre de navigation le temps de la connexion. Téléphone : dans la page, sous le parcours (la
 * fenêtre de Meta y prend tout l'écran).
 *
 * 🔴 AUCUN CLIC NÉCESSAIRE TANT QUE LA FENÊTRE EST OUVERTE : un clic dans la page la ferait passer derrière. Tous les
 * écrans sont dépliés et se lisent à la molette ; une capture ne s'agrandit (lien vers l'image) que fenêtre fermée.
 */
export function ModeOperatoire({ cas, fenetreOuverte, toujoursLa = false, numero, code, onMasquer, onEcrire, numeroAide }: {
  cas: CasModeOperatoire;
  fenetreOuverte: boolean;
  /** La fenêtre est ouverte depuis dix minutes (`ConnexionNumero.toujoursLa`) : l'aide passe en tête, sans un clic. */
  toujoursLa?: boolean;
  /** Le numéro fourni, rappelé à l'écran du numéro. */
  numero: string | null;
  /** Le code capté, montré en direct à l'écran du code (numéro fourni). */
  code: string | null;
  onMasquer(): void;
  /** « Écrivez-nous » (lot 4) ; absent : la session n'écrit pas au support (le lien de Claude). */
  onEcrire?: () => void;
  /** Notre numéro WhatsApp, après les étapes, fenêtre ouverte seulement : fermée, il est déjà sous le bouton de la page. */
  numeroAide?: string | null;
}) {
  const t = useT();
  const chezNous = useChezNous();
  // Une fenêtre passée derrière se retrouve dans la barre des tâches : un téléphone n'en a pas.
  const [telephone] = useState(() => typeof window !== 'undefined' && estTelephone(window));
  const { locale } = useLocale();
  const l = locale === 'en' ? 'en' : 'fr';
  const ecrans = MODE_OPERATOIRE[cas];
  const qr = ecrans.find((e) => e.cle === 'qr');
  return (
    <aside
      data-testid="mode-operatoire"
      data-cas={cas}
      aria-label={t('Dans la fenêtre de Meta', 'In Meta’s window')}
      // Fixé à gauche SEULEMENT fenêtre ouverte : fermée (un échec), il revient dans la page, sinon il couvrirait
      // « Rouvrir » ou « Reprendre la connexion » sur un écran étroit (vu sur /brancher, relecture du lot 3).
      className={`mt-6 rounded-carte border border-ink-200 bg-white ${fenetreOuverte ? 'lg:fixed lg:inset-y-0 lg:left-0 lg:z-50 lg:mt-0 lg:w-[380px] lg:overflow-y-auto lg:rounded-none lg:border-y-0 lg:border-l-0 lg:shadow-mm-lg' : ''}`}
    >
      <div className="sticky top-0 z-10 border-b border-ink-200 bg-white px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-ink-900">{t('Dans la fenêtre de Meta', 'In Meta’s window')}</p>
            <p className="text-xs text-ink-500">{NOM_DU_CAS[cas][l]}</p>
          </div>
          <button type="button" onClick={onMasquer} data-testid="mode-operatoire-masquer" className="text-xs font-medium text-brand-600 hover:underline">
            {t('Masquer', 'Hide')}
          </button>
        </div>
        {!telephone && (
          <p data-testid="mode-operatoire-derriere" className="mt-2 rounded-controle bg-alerte-50 px-2 py-1.5 text-xs text-ink-700">
            {t(
              'La fenêtre de Meta a disparu ? Elle est passée derrière : retrouvez-la dans la barre des tâches (ou Alt+Tab, Cmd+Tab sur Mac).',
              'Meta’s window disappeared? It went behind: find it in the taskbar (or Alt+Tab, Cmd+Tab on a Mac).',
            )}
          </p>
        )}
        {toujoursLa && (qr || onEcrire) && (
          <div data-testid="toujours-la" role="status" className="mt-2 rounded-controle border-2 border-brand-500 bg-brand-50 px-3 py-2 text-xs text-ink-900">
            <p className="text-sm font-semibold">{t(TOUJOURS_LA.titre.fr, TOUJOURS_LA.titre.en)}</p>
            {qr && (
              <>
                <p className="mt-1"><strong className="font-semibold">{t(TOUJOURS_LA.qr.fr, TOUJOURS_LA.qr.en)}</strong> <Consigne texte={qr.consigne[l]} /></p>
                <p className="mt-1">{t(TOUJOURS_LA.code.fr, TOUJOURS_LA.code.en)}</p>
              </>
            )}
            {onEcrire && (
              <p className="mt-1">
                {qr && t(TOUJOURS_LA.autre.fr, TOUJOURS_LA.autre.en)}
                <button type="button" onClick={onEcrire} data-testid="toujours-la-ecrire" className="font-semibold text-brand-600 hover:underline">
                  {chezNous ? t('Écrivez-nous (réponse sous 4 h ouvrées)', 'Write to us (reply within 4 business hours)') : t('Écrivez-nous', 'Write to us')}
                </button>
              </p>
            )}
          </div>
        )}
      </div>
      <ol className="space-y-6 px-4 py-4">
        {ecrans.map((e, i) => (
          <li key={e.cle} data-testid={`mode-operatoire-ecran-${e.cle}`}>
            <p className="flex items-baseline gap-2 text-sm font-semibold text-ink-900">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs text-white">{i + 1}</span>
              {e.titre[l]}
            </p>
            <p className="mt-1 text-sm text-ink-700">
              <Consigne texte={e.consigne[l]} />
            </p>
            {e.numero && numero && (
              <p data-testid="mode-operatoire-numero" className="mt-2 font-mono text-lg font-semibold text-ink-900">{numero}</p>
            )}
            {e.code && <CodeEnDirect code={code} />}
            {captureDe(e, l) && <Capture image={captureDe(e, l)!} titre={e.titre[l]} agrandissable={!fenetreOuverte} />}
          </li>
        ))}
      </ol>
      {fenetreOuverte && numeroAide && (
        <div data-testid="mode-operatoire-whatsapp" className="border-t border-ink-200 px-4 py-3 text-sm text-ink-700">
          <EcrireSurWhatsApp numero={numeroAide} connexion />
        </div>
      )}
      {onEcrire && (
        <p className="border-t border-ink-200 px-4 py-3 text-xs text-ink-700">
          {t('Bloqué ? ', 'Stuck? ')}
          <button type="button" onClick={onEcrire} data-testid="mode-operatoire-ecrire" className="font-semibold text-brand-600 hover:underline">
            {chezNous ? t('Écrivez-nous (réponse sous 4 h ouvrées)', 'Write to us (reply within 4 business hours)') : t('Écrivez-nous', 'Write to us')}
          </button>
          {fenetreOuverte && t(' : la fenêtre de Meta passera derrière.', ': Meta’s window will go behind.')}
        </p>
      )}
    </aside>
  );
}

/** Une consigne, le geste en gras. */
function Consigne({ texte }: { texte: string }) {
  return <>{morceauxDeConsigne(texte).map((m, k) => (m.gras ? <strong key={k} className="font-semibold text-ink-900">{m.texte}</strong> : <Fragment key={k}>{m.texte}</Fragment>))}</>;
}

/** Le code capté, comme l'encadré de la page, que la fenêtre de Meta cache ; un point qui pulse en attendant. */
function CodeEnDirect({ code }: { code: string | null }) {
  const t = useT();
  return (
    <div data-testid="mode-operatoire-code" className="mt-2 rounded-carte border-2 border-brand-500 bg-brand-50 px-3 py-2">
      {code ? (
        <span className="font-mono text-3xl font-semibold tracking-widest text-ink-900">{code}</span>
      ) : (
        <span className="flex items-center gap-2 text-sm font-medium text-ink-900">
          <span aria-hidden className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-brand-500 motion-reduce:animate-none" />
          {t('En attente du code…', 'Waiting for the code…')}
        </span>
      )}
    </div>
  );
}

/** La capture et ses repères (des cercles en pourcentage de l'image). Agrandissable seulement fenêtre fermée. */
function Capture({ image: { nom, reperes }, titre, agrandissable }: {
  image: { nom: string; reperes: readonly Repere[] };
  titre: string;
  agrandissable: boolean;
}) {
  const t = useT();
  const src = `/mode-operatoire/${nom}.webp`;
  const image = (
    <span className="relative block overflow-hidden rounded-controle border border-ink-200">
      {/* eslint-disable-next-line @next/next/no-img-element -- une capture statique, à sa taille : rien à optimiser */}
      <img src={src} alt={`${t('Écran de Meta', 'Meta screen')} : ${titre}`} className="block w-full" loading="lazy" />
      {reperes.map((r, k) => (
        <span key={k} aria-hidden data-testid="mode-operatoire-repere" className="pointer-events-none absolute rounded-full border-[3px] border-danger-500"
          style={{ left: `${r.x}%`, top: `${r.y}%`, width: `${r.l}%`, height: `${r.h}%` }} />
      ))}
    </span>
  );
  return (
    <div className="mt-2">
      {agrandissable ? (
        <a href={src} target="_blank" rel="noopener noreferrer" title={t('Voir en grand', 'View larger')} className="group block">
          {image}
          <span className="mt-1 inline-flex items-center gap-1 text-xs text-ink-500 group-hover:text-brand-600">
            <Icone nom="image" />{t('Voir en grand', 'View larger')}
          </span>
        </a>
      ) : image}
    </div>
  );
}
