'use client';

import { useState } from 'react';
import { Icone } from '@/components/Icone';
import { POLITIQUE_DE_CONFIDENTIALITE } from '@/components/MentionConditions';
import { Squelette } from '@/components/Squelette';
import { annonceUnAchat, PHRASES_CONSENTEMENT } from '@/lib/consentement';
import { useT } from '@/lib/i18n';
import { capacitesAnnoncees, type DemandeAffichee } from '@/lib/oauth';

/** La liste et ses phrases pèsent plus que la page : elles n'arrivent qu'au premier clic. */
const chargerListe = () => import('@/components/OutilsAutorises').then((m) => m.OutilsAutorises);
type ListeDOutils = Awaited<ReturnType<typeof chargerListe>>;

/**
 * CE QUE L'APPLICATION POURRA LIRE ET FAIRE, avant tout bouton : quelques phrases (`lib/consentement.ts`), et un bouton qui
 * déplie la liste complète des outils, rangée par famille. Un droit non demandé n'est annoncé nulle part.
 *
 * 🔴 `outilsMasques` vient du serveur, seul à savoir à qui il masque quoi (`src/mcp/openai.ts`). Absent, celui d'une API plus
 * ancienne, la page ne promet pas une liste complète qu'elle ne connaît pas : ni bouton, ni phrase sur les achats.
 *
 * La liste défile dans son cadre : dépliée, elle ne repousse le bouton « Autoriser » que d'une hauteur fixe.
 */
export function CapacitesConsentement({ demande }: { demande: DemandeAffichee }) {
  const t = useT();
  const { client, droits, outilsMasques } = demande;
  const domaine = demande.domaine ?? null;
  const { lire, faire } = capacitesAnnoncees(droits);
  return (
    <div className="space-y-3 rounded-carte border border-ink-200 bg-white p-6 text-sm text-ink-900" data-testid="autoriser-droits">
      {lire && (
        <p>
          <span className="font-medium">{t(`${client} pourra lire`, `${client} will be able to read`)}</span>{' '}
          {t(...PHRASES_CONSENTEMENT.lire)}
        </p>
      )}
      {faire && (
        <>
          <p>
            <span className="font-medium">{t(`${client} pourra agir à votre place :`, `${client} will be able to act on your behalf:`)}</span>{' '}
            {t(...PHRASES_CONSENTEMENT.agir)}
          </p>
          <p>
            {t(...PHRASES_CONSENTEMENT.clic)}
            {annonceUnAchat(outilsMasques) && <>{' '}{t(...PHRASES_CONSENTEMENT.achat)}</>}
          </p>
        </>
      )}
      {!lire && !faire && (
        <p>{t(`Cette page ne sait pas dire ce que ${client} pourra faire avec les droits demandés.`, `This page cannot tell what ${client} will be able to do with the requested permissions.`)}</p>
      )}
      {(lire || faire) && outilsMasques !== undefined && (
        <ListeADeplier
          libelle={faire
            ? t(`Voir tout ce que ${client} pourra faire`, `See everything ${client} will be able to do`)
            : t(`Voir tout ce que ${client} pourra lire`, `See everything ${client} will be able to read`)}
          droits={droits}
          outilsMasques={outilsMasques}
        />
      )}
      <p className="text-xs text-ink-500">
        {(lire || faire) && (
          <>
            {(demande.marque ?? 'epingle') === 'epingle'
              ? t(
                'Ces données seront lues par Claude et traitées par Anthropic, qui édite Claude.',
                'This data will be read by Claude and processed by Anthropic, the company behind Claude.',
              )
              : t(
                `Ces données seront lues par ${client} et traitées par son éditeur${domaine ? ` (${domaine})` : ''}.`,
                `This data will be read by ${client} and processed by its publisher${domaine ? ` (${domaine})` : ''}.`,
              )}{' '}
          </>
        )}
        <a href={t(...POLITIQUE_DE_CONFIDENTIALITE)} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700">
          {t('Notre politique de confidentialité', 'Our privacy policy')}
        </a>
      </p>
    </div>
  );
}

function ListeADeplier({ libelle, droits, outilsMasques }: { libelle: string; droits: readonly string[]; outilsMasques: readonly string[] }) {
  const t = useT();
  const [ouverte, setOuverte] = useState(false);
  const [Liste, setListe] = useState<ListeDOutils | 'echec' | null>(null);

  function basculer(): void {
    setOuverte(!ouverte);
    if (ouverte || typeof Liste === 'function') return;
    // Un échec (réseau, console republiée entre-temps) se dit dans le cadre, et rouvrir la liste réessaie : le consentement,
    // lui, reste à l'écran.
    setListe(null);
    chargerListe().then((c) => setListe(() => c), () => setListe('echec'));
  }

  return (
    <div>
      <button
        type="button"
        aria-expanded={ouverte}
        aria-controls="autoriser-liste"
        data-testid="autoriser-tout-voir"
        onClick={basculer}
        className="flex w-full items-center gap-1.5 py-1 text-start font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700"
      >
        <Icone nom="deplier" taille="petite" className={`shrink-0 transition-transform duration-150 motion-reduce:transition-none ${ouverte ? '' : '-rotate-90'}`} />
        {libelle}
      </button>
      <div id="autoriser-liste" hidden={!ouverte} className="mt-2 max-h-72 overflow-y-auto rounded-controle border border-ink-200" data-testid="autoriser-liste">
        {typeof Liste === 'function'
          ? <Liste droits={droits} outilsMasques={outilsMasques} />
          : Liste === 'echec'
            ? <p role="alert" className="px-3 py-2 text-xs text-danger-700">{t('La liste n’a pas pu être chargée : refermez-la, puis rouvrez-la pour réessayer.', 'The list could not be loaded: close it, then open it again to retry.')}</p>
            : <Squelette className="p-3" />}
      </div>
    </div>
  );
}
