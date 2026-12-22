'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Icone } from './Icone';
import { Bouton, classesBouton } from './Bouton';
import { useLocale, useT } from '@/lib/i18n';
import { balise } from '@/lib/locale';
import { payerPro } from '@/lib/api/offre';
import { erreurDeChargement } from '@/lib/http';
import { essaiTermine, jourDeFin, nomDeLOffre, type VueOffre } from '@/lib/offre';

/** Un prix en euros, sans centimes quand il n'en a pas (« 49 € », « 490 € »), comme la page Offre. */
const euros = (centimes: number): string => `${(centimes / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`;

/**
 * L'ÉCRAN DE L'ESSAI TERMINÉ (2026-12-18, Julien : « quand on arrive à la date tout se bloque, et là faudra déterminer
 * l'ux/ui qui permet au mec d'aller payer pour débloquer »). L'essai sans carte fini sans paiement, l'espace est en
 * formule Free et chaque écran de la console se ferme : à la place du verrou ordinaire (`EncartOffre`, « Cet écran fait
 * partie de l'offre Pro »), cet écran dit ce qui s'est passé, que rien n'est effacé, et fait payer d'un clic, au mois ou
 * à l'année (la page de Stripe), ou l'autre formule en vente. Un membre est invité à prévenir un administrateur.
 * « Continuer en formule Free » reste offert : la Free se pilote depuis Claude Code, l'accueil dit comment.
 */
export function EssaiTermine({ tenantId, vue, admin }: { tenantId: string; vue: VueOffre; admin: boolean }) {
  const t = useT();
  const { locale } = useLocale();
  const [enCours, setEnCours] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const essai = essaiTermine(vue);
  if (essai === null) return null;
  const nom = nomDeLOffre(essai.formule, t);
  const prix = essai.formule === 'solo' ? vue.prixSolo : vue.prixPro;
  const autre = essai.formule === 'solo' ? 'pro' as const : 'solo' as const;
  const prixAutre = autre === 'solo' ? (vue.grille.solo ? vue.prixSolo : null) : vue.prixPro;
  const contacts = vue.usage.contacts;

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
    <div className="mx-auto max-w-formulaire px-4 py-12 text-center" data-testid="essai-termine" data-formule={essai.formule}>
      <Icone nom="cadenas" taille="grande" className="mx-auto text-ink-400" />
      <h1 className="mt-3 text-lg font-semibold text-ink-900">
        {t(`Votre essai de la formule ${nom} est terminé`, `Your ${nom} plan trial has ended`)}
      </h1>
      <p className="mt-2 text-sm text-ink-700">
        {t(`Depuis le ${jourDeFin(essai.finLe, 'fr')}, votre espace est en formule Free et la console est fermée.`,
          `Since ${jourDeFin(essai.finLe, 'en')}, your workspace is on the Free plan and the console is closed.`)}
      </p>
      <p className="mt-1 text-sm text-ink-700">
        {contacts > 0
          ? t(`Rien n’est effacé : vos ${contacts.toLocaleString('fr-FR')} contacts, vos scénarios et vos modèles vous attendent.`,
            `Nothing is deleted: your ${contacts.toLocaleString(balise('en'))} contacts, your scenarios and your templates are waiting for you.`)
          : t('Rien n’est effacé : vos scénarios et vos modèles vous attendent.', 'Nothing is deleted: your scenarios and your templates are waiting for you.')}
      </p>
      {admin ? (
        <>
          {prix && (
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Bouton onClick={() => void payer('mois', 'mois', essai.formule)} enCours={enCours === 'mois'} disabled={enCours !== null} data-testid="essai-termine-payer-mois">
                {t(`Reprendre ${nom}, ${euros(prix.moisCentimes)} HT par mois`, `Resume ${nom}, ${euros(prix.moisCentimes)} excl. VAT a month`)}
              </Bouton>
              <Bouton variante="secondaire" onClick={() => void payer('an', 'an', essai.formule)} enCours={enCours === 'an'} disabled={enCours !== null} data-testid="essai-termine-payer-an">
                {t(`${euros(prix.anCentimes)} HT par an`, `${euros(prix.anCentimes)} excl. VAT a year`)}
              </Bouton>
            </div>
          )}
          {prix ? (
            <p className="mt-2 text-xs text-ink-500">
              {t('Le paiement se fait sur la page sécurisée de Stripe ; la console se rouvre dès qu’il est confirmé.',
                'Payment happens on Stripe’s secure page; the console reopens as soon as it is confirmed.')}
            </p>
          ) : (
            // La formule n'est pas en vente en ligne (ses prix ne sont pas posés) : le Support, sujet prérempli.
            <div className="mt-5">
              <Link href={`/support?sujet=${essai.formule}`} className={classesBouton('principal', 'normale')} data-testid="essai-termine-support">
                {t(`Reprendre la formule ${nom} : nous écrire`, `Resume the ${nom} plan: write to us`)}
              </Link>
            </div>
          )}
          {prixAutre && (
            <p className="mt-4 text-sm text-ink-700">
              {autre === 'pro'
                ? t('Besoin d’une équipe ou de plus de contacts ?', 'Need a team or more contacts?')
                : t('Un seul utilisateur vous suffit ?', 'Only one user?')}{' '}
              <button type="button" disabled={enCours !== null} onClick={() => void payer('autre', 'mois', autre)} data-testid="essai-termine-autre"
                className="font-semibold text-brand-600 hover:underline disabled:opacity-60">
                {t(`Formule ${nomDeLOffre(autre, t)}, ${euros(prixAutre.moisCentimes)} HT par mois`, `${nomDeLOffre(autre, t)} plan, ${euros(prixAutre.moisCentimes)} excl. VAT a month`)}
              </button>
            </p>
          )}
        </>
      ) : (
        <p className="mt-5 text-sm font-semibold text-ink-900" data-testid="essai-termine-membre">
          {t(`Pour retrouver la console, demandez à un administrateur de votre espace de reprendre la formule ${nom}.`,
            `To get the console back, ask an admin of your workspace to resume the ${nom} plan.`)}
        </p>
      )}
      {erreur && <p className="mt-3 text-sm text-danger" data-testid="essai-termine-erreur">{erreur}</p>}
      <div className="mt-6 flex flex-wrap justify-center gap-x-4 gap-y-2 border-t border-ink-100 pt-4 text-sm">
        <Link href="/accueil" className="text-ink-700 underline hover:text-ink-900" data-testid="essai-termine-free">
          {t('Continuer en formule Free, depuis Claude Code', 'Carry on with the Free plan, from Claude Code')}
        </Link>
        <Link href="/offre" className={classesBouton('discret', 'petite')} data-testid="essai-termine-offres">
          {t('Comparer les formules', 'Compare plans')}
        </Link>
      </div>
    </div>
  );
}
