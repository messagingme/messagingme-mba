'use client';

import { useEffect, useState } from 'react';
import { Bouton } from '@/components/Bouton';
import { useConfirmation } from '@/components/Confirmation';
import { DemarrerPro } from '@/components/DemarrerPro';
import { MbaNotice } from '@/components/MbaNotice';
import { useT, useLocale } from '@/lib/i18n';
import { balise } from '@/lib/locale';
import { erreurDeChargement } from '@/lib/http';
import { lireTarifPro, portailPro, resilierPro, type TarifPro } from '@/lib/api/offre';
import { relireOffre } from '@/lib/use-offre';
import { phraseFormulePro, type StatutAbonnementPro, type VueOffre } from '@/lib/offre';
import { TESTID_CSM } from '@/lib/partage/cibles-console';
import { TARIFS_HT } from '@/lib/partage/devises';
import { prixEn } from '@/lib/prix';

/**
 * L'ABONNEMENT PRO DIT EN CLAIR (2026-10-26, demande de Julien : « super clair sur quand l'abonnement commence, quand il
 * s'arrête, son statut »). En tête de l'onglet Offre : le statut, la formule et son prix, la souscription, le prochain
 * renouvellement ou la fin, l'essai ; puis « Résilier », « Annuler la résiliation » et « Changer de carte bancaire ».
 *
 * 🔴 LE STATUT ET LES DATES VIENNENT DU SERVEUR (`VueOffre.abonnement`, `statutDuPro`), jamais recalculés ici.
 * ⚠️ LE MONTANT DU PROCHAIN PRÉLÈVEMENT N'EST PAS ANNONCÉ : un code promo le rendrait faux. La formule dit son prix HT,
 * les factures disent ce qui a été payé.
 * 🔴 RÉSILIER SE CONFIRME, avec la date exacte de fin et ce que devient le numéro fourni ; annuler la résiliation, non
 * (le geste ne retire rien). Après l'un ou l'autre, la vue est relue (`relireOffre`) : la suite du numéro en dépend aussi.
 */
export function AbonnementPro({ tenantId, vue }: { tenantId: string; vue: VueOffre & { abonnement: NonNullable<VueOffre['abonnement']> } }) {
  const t = useT();
  const { locale } = useLocale();
  const confirmer = useConfirmation();
  const a = vue.abonnement;
  const [geste, setGeste] = useState<'resilier' | 'reprendre' | 'carte' | null>(null);
  // Le tarif réel de l'abonné, lu chez Stripe (2026-10-26) : `undefined` tant qu'il n'est pas lu (aucun montant affiché,
  // pour ne pas montrer un instant celui de la grille), `null` s'il est illisible (la grille sert).
  const [tarif, setTarif] = useState<TarifPro | null | undefined>(undefined);
  const vivantPro = a.statut !== 'termine';
  useEffect(() => {
    if (!vivantPro) return;
    let actif = true;
    lireTarifPro(tenantId).then((r) => { if (actif) setTarif(r); }).catch(() => { if (actif) setTarif(null); });
    return () => { actif = false; };
  }, [tenantId, vivantPro]);
  const [erreur, setErreur] = useState<string | null>(null);
  // « Démarrer la formule Pro maintenant » (révision du 2026-11-04) : ce que le démarrage a donné, gardé après la relecture
  // de l'offre (le statut passe alors à « Actif » et le bouton s'en va).
  const [demarrage, setDemarrage] = useState<'paye' | 'en_attente' | null>(null);

  const date = (iso: string): string => new Date(iso).toLocaleDateString(balise(locale), { day: 'numeric', month: 'long', year: 'numeric' });
  const devise = vue.devise.code;

  const STATUTS: Record<StatutAbonnementPro, { libelle: string; classes: string }> = {
    actif: { libelle: t('Actif', 'Active'), classes: 'bg-succes-50 text-succes-700' },
    essai: { libelle: t('Essai gratuit', 'Free trial'), classes: 'bg-brand-50 text-brand-700' },
    en_retard: { libelle: t('Paiement en retard', 'Payment overdue'), classes: 'bg-danger-50 text-danger-700' },
    resiliation_programmee: { libelle: t('Résiliation programmée', 'Cancellation scheduled'), classes: 'bg-alerte-50 text-alerte-700' },
    termine: { libelle: t('Terminé', 'Ended'), classes: 'bg-ink-100 text-ink-700' },
  };
  const statut = STATUTS[a.statut];
  const vivant = a.statut !== 'termine';
  // Le Solo (spec du 2026-12-16) partage cette carte : son nom, son prix de grille. Un Pro qui descend au Solo le dit à la
  // place du retour en Free, et « Garder le Pro » y annule la résiliation, la descente avec elle (côté serveur).
  const nom = a.formule === 'solo' ? 'Solo' : 'Pro';
  const apres = a.descenteSolo
    ? t('passe en formule Solo, sur la même carte', 'moves to Solo, on the same card')
    : t('repasse en formule Free', 'goes back to Free');

  // La formule et son prix HT ; les utilisateurs payés en plus, s'il y en a, à leur prix de la même formule.
  // Le prix de l'abonné d'abord (Stripe), celui de la grille à défaut : ils diffèrent le jour où le tarif change.
  const grille = a.formule === 'solo' ? vue.prixSolo : vue.prixPro;
  const prixGrille = grille ? (a.periodicite === 'an' ? grille.anCentimes : grille.moisCentimes) : null;
  const prix = tarif === undefined && vivantPro ? null : (tarif?.proHtCentimes ?? prixGrille);
  const formule = phraseFormulePro(a.periodicite, prix, devise, t);
  const achetes = vue.sieges?.achetes ?? 0;
  const prixSiegeGrille = vue.prixSiege ? (a.periodicite === 'an' ? vue.prixSiege.anCentimes : vue.prixSiege.moisCentimes) : null;
  const prixSiege = tarif === undefined && vivantPro ? null : (tarif?.siegeHtCentimes ?? prixSiegeGrille);
  const remise = tarif?.remise === true
    ? t(' (une remise s’applique : vos factures disent le montant payé)', ' (a discount applies: your invoices show the amount paid)')
    : '';
  const sieges = achetes > 0
    ? (prixSiege === null
      ? t(`, plus ${achetes} utilisateur${achetes > 1 ? 's' : ''} payé${achetes > 1 ? 's' : ''} en plus`, `, plus ${achetes} paid extra user${achetes > 1 ? 's' : ''}`)
      : t(`, plus ${achetes} utilisateur${achetes > 1 ? 's' : ''} à ${prixEn(prixSiege, devise)} HT`, `, plus ${achetes} user${achetes > 1 ? 's' : ''} at ${prixEn(prixSiege, devise)} excl. VAT`))
    : '';

  // La fin si l'on résiliait maintenant : celle de l'essai qui court, sinon celle de la période payée.
  const finSiResiliation = a.essaiFinLe ?? a.prochaineEcheanceLe;

  async function resilier(): Promise<void> {
    const quand = finSiResiliation
      ? t(`jusqu’au ${date(finSiResiliation)}`, `until ${date(finSiResiliation)}`)
      : t('jusqu’à la fin de la période en cours', 'until the end of the current period');
    const numero = vue.suiteDuNumero === null
      ? ''
      : vue.suiteDuNumero.rendreNumero
        ? t('\n\nVotre numéro WhatsApp fourni sera alors rendu : ses envois seront coupés, puis il sera libéré 7 jours après.',
          '\n\nYour provided WhatsApp number will then be given back: its sending stops, and it is released 7 days later.')
        : t(`\n\nVotre numéro WhatsApp fourni passera alors à ${prixEn(TARIFS_HT[devise].numero.mois, devise)} HT par mois, sur la même carte. Vous pouvez aussi choisir de le rendre, plus bas sur cette page.`,
          `\n\nYour provided WhatsApp number will then cost ${prixEn(TARIFS_HT[devise].numero.mois, devise)} excl. VAT a month, on the same card. You can also choose to give it back, further down this page.`);
    const essai = a.essaiFinLe ? t(' Vous ne serez pas prélevé.', ' You will not be charged.') : t(' Rien n’est remboursé.', ' Nothing is refunded.');
    const ok = await confirmer({
      titre: t(`Résilier votre abonnement ${nom}`, `Cancel your ${nom} subscription`),
      message: t(
        `Votre formule ${nom} reste ouverte ${quand} : vous gardez tout jusque-là.${essai} Ensuite, votre espace repasse en formule Free.${numero}\n\nVous pourrez annuler cette résiliation jusqu’à cette date.`,
        `Your ${nom} plan stays open ${quand}: you keep everything until then.${essai} After that, your workspace goes back to Free.${numero}\n\nYou can cancel this cancellation until that date.`,
      ),
      confirmer: t('Résilier', 'Cancel subscription'),
    });
    if (!ok) return;
    await changer(true);
  }

  async function changer(resilier: boolean): Promise<void> {
    setGeste(resilier ? 'resilier' : 'reprendre');
    setErreur(null);
    try {
      await resilierPro(tenantId, resilier);
      await relireOffre(tenantId);
    } catch (err) {
      setErreur(erreurDeChargement(err, t));
    } finally {
      setGeste(null);
    }
  }

  async function carte(): Promise<void> {
    setGeste('carte');
    setErreur(null);
    try {
      window.location.assign((await portailPro(tenantId)).url);
    } catch (err) {
      setGeste(null);
      setErreur(erreurDeChargement(err, t));
    }
  }

  const lignes: Array<{ cle: string; libelle: string; valeur: string }> = [
    { cle: 'formule', libelle: t('Formule', 'Billing'), valeur: `${formule}${sieges}${remise}` },
    { cle: 'debut', libelle: t('Souscrit le', 'Started on'), valeur: date(a.debutLe) },
  ];
  if (a.essaiFinLe) lignes.push({ cle: 'essai', libelle: t('Essai gratuit', 'Free trial'), valeur: t(`jusqu’au ${date(a.essaiFinLe)}`, `until ${date(a.essaiFinLe)}`) });
  if (a.prochaineEcheanceLe) {
    lignes.push(a.essaiFinLe
      ? { cle: 'echeance', libelle: t('Premier paiement', 'First payment'), valeur: date(a.prochaineEcheanceLe) }
      : { cle: 'echeance', libelle: t('Prochain renouvellement', 'Next renewal'), valeur: date(a.prochaineEcheanceLe) });
  }
  if (a.finPrevueLe) lignes.push({ cle: 'fin', libelle: t('Fin de l’abonnement', 'Subscription ends'), valeur: date(a.finPrevueLe) });
  else if (vivant) {
    lignes.push({
      cle: 'fin', libelle: t('Fin de l’abonnement', 'Subscription ends'),
      valeur: a.periodicite === 'an'
        ? t('aucune : il se renouvelle chaque année tant que vous ne le résiliez pas', 'none: it renews every year until you cancel it')
        : t('aucune : il se renouvelle chaque mois tant que vous ne le résiliez pas', 'none: it renews every month until you cancel it'),
    });
  }
  if (a.finiLe) {
    lignes.push({
      cle: 'fini', libelle: t('Terminé le', 'Ended on'),
      valeur: a.finRaison === 'impaye' ? t(`${date(a.finiLe)}, faute de paiement`, `${date(a.finiLe)}, for non-payment`) : date(a.finiLe),
    });
  }

  return (
    <section className="rounded-carte border border-ink-200 bg-white p-5" data-testid={TESTID_CSM.abonnementPro} data-statut={a.statut}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-ink-900">
          {vivant ? t(`Votre abonnement ${nom}`, `Your ${nom} subscription`) : t(`Votre ancien abonnement ${nom}`, `Your former ${nom} subscription`)}
        </h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statut.classes}`} data-testid="offre-abonnement-statut">{statut.libelle}</span>
      </div>

      <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
        {lignes.map((l) => (
          <div key={l.cle} className="contents" data-testid={`offre-abonnement-${l.cle}`}>
            <dt className="text-ink-500">{l.libelle}</dt>
            <dd className="text-ink-900">{l.valeur}</dd>
          </div>
        ))}
      </dl>

      {a.statut === 'en_retard' && (
        <p className="mt-3 text-sm text-danger" data-testid="offre-abonnement-retard">
          {t(`Le dernier paiement n’est pas passé. Stripe va retenter le prélèvement : mettez à jour votre carte bancaire pour garder la formule ${nom}.`,
            `The last payment did not go through. Stripe retries: update your card to keep ${nom}.`)}
        </p>
      )}
      {a.statut === 'resiliation_programmee' && a.finPrevueLe && (
        <p className="mt-3 text-sm text-ink-700" data-testid="offre-abonnement-resilie">
          {a.descenteSolo
            ? t(`Votre formule Pro reste ouverte jusqu’au ${date(a.finPrevueLe)}, puis votre espace ${apres}. Vous pouvez encore garder le Pro.`,
              `Your Pro plan stays open until ${date(a.finPrevueLe)}, then your workspace ${apres}. You can still keep Pro.`)
            : t(`Votre formule ${nom} reste ouverte jusqu’au ${date(a.finPrevueLe)}, puis votre espace ${apres}. Vous pouvez encore annuler la résiliation.`,
              `Your ${nom} plan stays open until ${date(a.finPrevueLe)}, then your workspace ${apres}. You can still cancel the cancellation.`)}
        </p>
      )}
      {a.statut === 'essai' && a.essaiFinLe && (
        <p className="mt-3 text-sm text-ink-700" data-testid="offre-essai-fin">
          {t(`Votre essai de la formule Pro se termine le ${date(a.essaiFinLe)} : sans résiliation, le premier paiement a lieu ce jour-là.`,
            `Your Pro trial ends on ${date(a.essaiFinLe)}: unless you cancel, the first payment happens that day.`)}
        </p>
      )}
      {/* Démarrer maintenant (révision du 2026-11-04, décision 6) : pendant l'essai seulement. Une résiliation programmée
          a son propre statut et ne le montre pas, le serveur la refuserait. Le tarif lu d'abord (ou illisible : la grille),
          pour que la confirmation dise toujours le prix (jaune 9 de la relecture du lot A5). */}
      {a.statut === 'essai' && tarif !== undefined && (
        <div className="mt-3">
          <DemarrerPro
            tenantId={tenantId}
            formule={`${formule}${sieges}`}
            {...(tarif?.remise === true ? { suite: t('Une remise s’applique : votre facture dira le montant payé.', 'A discount applies: your invoice will show the amount paid.') } : {})}
            onDemarre={async (paye) => { setDemarrage(paye ? 'paye' : 'en_attente'); await relireOffre(tenantId); }}
            testid="offre-demarrer-pro"
          />
        </div>
      )}
      {demarrage === 'paye' && (
        <div className="mt-3">
          <MbaNotice kind="success" testid="offre-demarrage-paye">
            {t('Votre formule Pro a démarré : le premier paiement est fait. Sa facture s’ajoute à vos factures, rechargez la page pour la voir.',
              'Your Pro plan has started: the first payment is made. Its invoice is added to your invoices, reload the page to see it.')}
          </MbaNotice>
        </div>
      )}
      {demarrage === 'en_attente' && (
        <div className="mt-3">
          <MbaNotice kind="warning" testid="offre-demarrage-attente">
            {t('Votre essai est arrêté et le premier paiement est en cours chez votre banque : il est confirmé à son encaissement, sous quelques jours.',
              'Your trial is over and the first payment is being processed by your bank: it is confirmed once collected, within a few days.')}
          </MbaNotice>
        </div>
      )}

      {vivant && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {a.finPrevueLe === null ? (
            <Bouton variante="secondaire" onClick={() => void resilier()} enCours={geste === 'resilier'} disabled={geste !== null} data-testid="offre-resilier">
              {t('Résilier mon abonnement', 'Cancel my subscription')}
            </Bouton>
          ) : (
            <Bouton onClick={() => void changer(false)} enCours={geste === 'reprendre'} disabled={geste !== null} data-testid="offre-reprendre">
              {a.descenteSolo ? t('Garder le Pro', 'Keep Pro') : t('Annuler la résiliation', 'Keep my subscription')}
            </Bouton>
          )}
          <Bouton variante={a.statut === 'en_retard' ? 'principal' : 'secondaire'} onClick={() => void carte()} enCours={geste === 'carte'} disabled={geste !== null} data-testid="offre-portail">
            {t('Changer de carte bancaire', 'Change card')}
          </Bouton>
        </div>
      )}
      {vivant && (
        <p className="mt-2 text-xs text-ink-500">
          {t('La carte se change sur la page sécurisée de Stripe. Vos factures sont plus bas sur cette page.',
            'The card is changed on Stripe’s secure page. Your invoices are further down this page.')}
        </p>
      )}
      {erreur && <p className="mt-2 text-sm text-danger" data-testid="offre-abonnement-erreur">{erreur}</p>}
    </section>
  );
}
