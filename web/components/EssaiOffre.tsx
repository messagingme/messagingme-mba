'use client';

import { useState } from 'react';
import { Bouton } from '@/components/Bouton';
import { useLocale, useT } from '@/lib/i18n';
import { payerPro } from '@/lib/api/offre';
import { erreurDeChargement } from '@/lib/http';
import { essaiEnCours, jourDeFin, joursDEssai, nomDeLOffre, type VueOffre } from '@/lib/offre';
import { TESTID_CSM } from '@/lib/partage/cibles-console';

/** Un prix en euros, sans centimes quand il n'en a pas (« 49 € », « 490 € »), comme la page Offre. */
const euros = (centimes: number): string => `${(centimes / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`;

/**
 * L'ESSAI GRATUIT SANS CARTE QUI COURT, SUR LA PAGE OFFRE (2026-12-17). Aucun abonnement n'existe chez Stripe pendant cet
 * essai : ni portail, ni « premier paiement ce jour-là ». La page dit la fin de l'essai et où payer pour garder la
 * formule, au mois ou à l'année (la page de Stripe, qui prélève tout de suite et met fin à l'essai), et propose l'autre
 * formule en vente. `id="payer"` : le bandeau de l'essai et ses deux e-mails y mènent.
 */
export function EssaiOffre({ tenantId, vue }: { tenantId: string; vue: VueOffre }) {
  const t = useT();
  const { locale } = useLocale();
  const [enCours, setEnCours] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const essai = essaiEnCours(vue);
  if (essai === null) return null;
  const nom = nomDeLOffre(essai.formule, t);
  const prix = essai.formule === 'solo' ? vue.prixSolo : vue.prixPro;
  const autre = essai.formule === 'solo' ? 'pro' as const : 'solo' as const;
  const prixAutre = autre === 'solo' ? (vue.grille.solo ? vue.prixSolo : null) : vue.prixPro;

  async function payer(cle: string, periodicite: 'mois' | 'an', formule: 'pro' | 'solo'): Promise<void> {
    setEnCours(cle);
    setErreur(null);
    try {
      window.location.assign((await payerPro(tenantId, periodicite, formule)).url);
    } catch (err) {
      setEnCours(null);
      setErreur(erreurDeChargement(err, t));
    }
  }

  return (
    <section id="payer" className="scroll-mt-24 rounded-carte border border-brand-200 bg-brand-50 p-5" data-testid={TESTID_CSM.essaiEnCours} data-formule={essai.formule}>
      {essai.finLe === null ? (
        <>
          <h2 className="text-sm font-semibold text-ink-900">
            {t(`Formule ${nom} : essai gratuit de ${joursDEssai(vue, essai.formule)} jours, qui démarrera à la connexion de votre numéro`,
              `${nom} plan: ${joursDEssai(vue, essai.formule)}-day free trial, starting when your number is connected`)}
          </h2>
          <p className="mt-1 text-sm text-ink-700">
            {t('Aucune carte ne vous a été demandée et rien n’est prélevé. L’essai compte ses jours à partir de la connexion de votre numéro WhatsApp ; d’ici là, sur la page « Connecter WhatsApp », vous pouvez encore changer de formule.',
              'No card was asked for and nothing is charged. The trial counts its days from when your WhatsApp number is connected; until then, on the “Connect WhatsApp” page, you can still change plans.')}
          </p>
        </>
      ) : (
        <>
          <h2 className="text-sm font-semibold text-ink-900">
            {t(`Essai gratuit de la formule ${nom} jusqu’au ${jourDeFin(essai.finLe, locale)}`, `Free trial of the ${nom} plan until ${jourDeFin(essai.finLe, locale)}`)}
          </h2>
          <p className="mt-1 text-sm text-ink-700">
            {t(`Aucune carte ne vous a été demandée et rien n’est prélevé. Pour garder la formule ${nom}, payez-la avant cette date : sinon votre espace repasse en formule Free ce jour-là, sans rien perdre de ses contacts.`,
              `No card was asked for and nothing is charged. To keep the ${nom} plan, pay for it before that date: otherwise your workspace goes back to the Free plan that day, keeping all its contacts.`)}
          </p>
        </>
      )}
      {prix && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Bouton onClick={() => void payer('mois', 'mois', essai.formule)} enCours={enCours === 'mois'} disabled={enCours !== null} data-testid="offre-essai-payer-mois">
            {t(`Payer ${nom} mensuel, ${euros(prix.moisCentimes)} HT`, `Pay ${nom} monthly, ${euros(prix.moisCentimes)} excl. VAT`)}
          </Bouton>
          <Bouton variante="secondaire" onClick={() => void payer('an', 'an', essai.formule)} enCours={enCours === 'an'} disabled={enCours !== null} data-testid="offre-essai-payer-an">
            {t(`Payer ${nom} annuel, ${euros(prix.anCentimes)} HT`, `Pay ${nom} yearly, ${euros(prix.anCentimes)} excl. VAT`)}
          </Bouton>
        </div>
      )}
      {prixAutre && (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-ink-700">
          <span>
            {autre === 'pro'
              ? t('Besoin d’une équipe ou de plus de contacts ?', 'Need a team or more contacts?')
              : t('Un seul utilisateur vous suffit ?', 'Only one user?')}
          </span>
          <Bouton variante="secondaire" taille="petite" onClick={() => void payer('autre', 'mois', autre)} enCours={enCours === 'autre'} disabled={enCours !== null} data-testid="offre-essai-autre">
            {t(`Payer la formule ${nomDeLOffre(autre, t)}, ${euros(prixAutre.moisCentimes)} HT par mois`, `Pay for the ${nomDeLOffre(autre, t)} plan, ${euros(prixAutre.moisCentimes)} excl. VAT a month`)}
          </Bouton>
        </p>
      )}
      {erreur && <p className="mt-3 text-sm text-danger" data-testid="offre-essai-erreur">{erreur}</p>}
    </section>
  );
}
