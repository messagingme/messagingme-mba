'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Icone } from './Icone';
import { Bouton, classesBouton } from './Bouton';
import { basculerVers } from '@/lib/basculer';
import { clientOuvert } from '@/lib/espace-agence';
import { useLocale, useT } from '@/lib/i18n';
import { TUTORIEL_DE_LA_FONCTION, agenceDuMarchand, libelleFonction, nomDeLOffre, offreQuiOuvre, type FonctionOffre, type VueOffre } from '@/lib/offre';

/**
 * L'ÉCRAN D'UNE FONCTION QUE L'OFFRE N'OUVRE PAS (lot 6), à la place de l'écran lui-même : la coquille le pose quand on
 * arrive sur une adresse payante (un favori, un lien partagé, le menu grisé). Sans lui, l'écran se monterait et chacun de
 * ses appels prendrait un 402 : une page d'erreurs au lieu d'une phrase qui dit quoi faire.
 *
 * Chez le client d'une agence, la phrase renvoie à elle. Quand c'est ELLE qui lit, entrée chez lui depuis sa liste, la phrase lui dit
 * de changer la formule et le bouton l'y ramène : « Voyez avec » son propre nom ne lui disait rien (essai du 2026-12-27).
 */
export function EncartOffre({ fonction, vue, tenantId }: { fonction: FonctionOffre; vue: VueOffre; tenantId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const offre = offreQuiOuvre(vue, fonction);
  const agence = agenceDuMarchand(vue);
  const visite = clientOuvert(tenantId);
  const versSaFormule = async (): Promise<void> => {
    if (visite === null) return;
    setEnCours(true);
    setErreur(null);
    try {
      await basculerVers(tenantId, visite.agence, `/clients?client=${encodeURIComponent(tenantId)}`);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : t('Changement d’espace impossible.', 'Could not switch workspace.'));
      setEnCours(false);
    }
  };
  const tutoriel = TUTORIEL_DE_LA_FONCTION[fonction];
  return (
    <div className="mx-auto max-w-formulaire px-4 py-12 text-center" data-testid="encart-offre">
      <Icone nom="cadenas" taille="grande" className="mx-auto text-ink-400" />
      <h1 className="mt-3 text-lg font-semibold text-ink-900">{libelleFonction(fonction, t)}</h1>
      <p className="mt-2 text-sm text-ink-500">
        {visite !== null
          ? t(`Cet écran ne fait pas partie de la formule de ${visite.nom}, ${nomDeLOffre(vue.offre, t)}. Changez sa formule pour l’ouvrir.`,
            `This screen is not part of ${visite.nom}’s plan, ${nomDeLOffre(vue.offre, t)}. Change their plan to open it.`)
          : agence !== null
          ? t(`Cet écran ne fait pas partie de votre formule, ${nomDeLOffre(vue.offre, t)}. Voyez avec ${agence}.`,
            `This screen is not part of your plan, ${nomDeLOffre(vue.offre, t)}. Ask ${agence}.`)
          : offre
          ? t(`Cet écran fait partie de l’offre ${nomDeLOffre(offre, t)}. Votre espace est en offre ${nomDeLOffre(vue.offre, t)}.`,
            `This screen is part of the ${nomDeLOffre(offre, t)} plan. Your workspace is on the ${nomDeLOffre(vue.offre, t)} plan.`)
          : t('Cet écran ne fait pas partie de votre offre.', 'This screen is not part of your plan.')}
      </p>
      {/* La console fermée (spec offres v2) : la Free fait la même chose depuis Claude Code, Cursor ou l'API, et l'accueil
          dit comment. Sans ce renvoi, l'encart ne proposerait que de payer. */}
      {fonction === 'console' && (
        <p className="mt-2 text-sm text-ink-500" data-testid="encart-offre-console">
          {t('En formule Free, votre espace se pilote depuis votre IA ou par l’API : l’accueil vous montre comment.',
            'On Free, your workspace is run from your AI or the API: the home page shows you how.')}
        </p>
      )}
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {fonction === 'console' && (
          <Link href="/accueil" className={classesBouton('secondaire', 'normale')} data-testid="encart-offre-accueil">
            {t('Piloter depuis votre IA', 'Run it from your AI')}
          </Link>
        )}
        {/* Spec Business : là où le Pro perd un assistant, la fiche qui fait la même chose pas à pas. */}
        {tutoriel && (
          <a href={locale === 'en' ? tutoriel.en : tutoriel.fr} target="_blank" rel="noreferrer" className={classesBouton('secondaire', 'normale')} data-testid="encart-offre-tutoriel">
            {t('Le faire pas à pas', 'Do it step by step')}
          </a>
        )}
        {visite !== null && (
          <Bouton type="button" enCours={enCours} disabled={enCours} onClick={() => { void versSaFormule(); }} data-testid="encart-offre-agence">
            {t('Changer sa formule', 'Change their plan')}
          </Bouton>
        )}
        {visite === null && agence === null && (
          <Link href={`/offre?fonction=${fonction}`} className={classesBouton('principal', 'normale')} data-testid="encart-offre-lien">
            {t('Voir les offres', 'See plans')}
          </Link>
        )}
      </div>
      {erreur && <p className="mt-3 text-sm text-danger-700" role="alert">{erreur}</p>}
    </div>
  );
}
