'use client';

import { Bouton } from '@/components/Bouton';
import { MbaNotice } from '@/components/MbaNotice';
import type { PageProposition, SuiteDevis } from '@/lib/api/propositions';
import { formatDate } from '@/lib/day';
import { useLocale, useT } from '@/lib/i18n';
import { ecrireEuros } from '@/lib/partage/proposition';
import { useNomDuDevis } from './Statut';

/** Le devis d'une page, dans son formulaire : lequel, combien, et ce qu'un enregistrement lui fera ou ne lui a pas fait. */
export function BlocDevis({ page, suite, enCours, onReessayer }: {
  page: PageProposition;
  /** Ce qu'a donné le dernier enregistrement de cet écran ; `null` avant le premier. */
  suite: SuiteDevis | null;
  enCours: boolean;
  onReessayer: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const nom = useNomDuDevis();
  const { devis } = page;
  if (!devis) {
    return (
      <Cadre>
        <p className="mt-1 text-xs leading-relaxed text-ink-500">
          {t('Aucun pour l’instant. Le premier se génère sur la page du client, avec le code de l’équipe.', 'None yet. The first one is generated on the customer’s page, with the team code.')}
        </p>
      </Cadre>
    );
  }
  const engage = devis.statut === 'accepte' || devis.statut === 'facture';
  const raison = {
    panne: t('Pennylane n’a pas répondu : le devis porte encore les anciens réglages.', 'Pennylane did not respond: the quote still has the old settings.'),
    en_cours: t('Le devis est en train de s’écrire : réessayez dans quelques secondes.', 'The quote is being written: try again in a few seconds.'),
    siren_introuvable: t(
      'Pennylane ne connaît pas ce SIREN et l’annuaire ne donne pas son adresse : corrigez-le, ou créez ce client dans Pennylane.',
      'Pennylane does not know this SIREN and the directory has no address for it: fix it, or create this customer in Pennylane.',
    ),
    pas_configure: t('Les devis ne sont pas encore configurés sur le serveur.', 'Quotes are not configured on the server yet.'),
  }[suite as string] ?? t('Le devis ne suit pas encore les derniers réglages de la page.', 'The quote does not match the latest page settings yet.');

  return (
    <Cadre>
      <p className="mt-1 break-words text-sm font-medium text-ink-900">{devis.numero}</p>
      <p className="text-xs leading-relaxed text-ink-700">
        <span className="tabular-nums">{ecrireEuros(devis.montantMicroEur)} {t('HT', 'before tax')}</span>
        {page.regleeParLeClient && `, ${t('avec les réglages du client', 'with the customer’s settings')}`}
        <span className="block text-ink-500">{t(`Écrit le ${formatDate(devis.ecritLe, locale)}`, `Written on ${formatDate(devis.ecritLe, locale)}`)}</span>
        {page.anciensDevis.length > 0 && (
          <span className="block break-words text-ink-500">
            {t('Avant lui', 'Before it')} : {page.anciensDevis.map((d) => `${d.numero} (${nom(d.statut)})`).join(', ')}
          </span>
        )}
      </p>
      {devis.statut !== 'en_attente' && (
        <div className="mt-2">
          <MbaNotice kind="warning" testid="proposition-devis-ferme">
            {engage
              ? t(`Ce devis est ${nom(devis.statut)} : enregistrer change la page, pas le devis.`, `This quote is ${nom(devis.statut)}: saving changes the page, not the quote.`)
              : t(
                `Ce devis est ${nom(devis.statut)}. Le prochain généré sur la page du client en sera un nouveau.`,
                `This quote is ${nom(devis.statut)}. The next one generated on the customer’s page will be a new one.`,
              )}
          </MbaNotice>
        </div>
      )}
      {!page.devisAJour && (
        <div className="mt-2 space-y-2" data-testid="proposition-devis-retard">
          <p className="text-xs leading-relaxed text-danger-700">
            {page.statut === 'en_ligne' ? raison : t('Le devis suivra à la remise en ligne de la page.', 'The quote will follow when the page is put back online.')}
          </p>
          {page.statut === 'en_ligne' && (
            <Bouton type="button" variante="secondaire" taille="petite" disabled={enCours} data-testid="proposition-devis-reessayer" onClick={onReessayer}>
              {t('Réessayer', 'Try again')}
            </Bouton>
          )}
        </div>
      )}
    </Cadre>
  );
}

function Cadre({ children }: { children: React.ReactNode }) {
  const t = useT();
  return (
    <div data-testid="proposition-devis">
      <h3 className="text-xs font-medium text-ink-500">{t('Devis', 'Quote')}</h3>
      {children}
    </div>
  );
}
