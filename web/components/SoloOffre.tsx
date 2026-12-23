'use client';

import { useState } from 'react';
import { Bouton } from '@/components/Bouton';
import { useConfirmation } from '@/components/Confirmation';
import { useT } from '@/lib/i18n';
import { balise, dire } from '@/lib/locale';
import { relireOffre } from '@/lib/use-offre';
import { demarrerEssai, payerPro } from '@/lib/api/offre';
import { erreurDeChargement } from '@/lib/http';
import { essaiOffert, type VueOffre } from '@/lib/offre';
import { TESTID_CSM } from '@/lib/partage/cibles-console';

/** Un prix en euros, sans centimes quand il n'en a pas (« 15 € », « 150 € »). */
const euros = (centimes: number): string => `${(centimes / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`;
const dateLongue = (iso: string, locale: 'fr' | 'en'): string =>
  new Date(iso).toLocaleDateString(balise(locale), { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * LA FORMULE SOLO SUR LA PAGE OFFRE (spec du 2026-12-16, lot 2). Rien ne s'affiche tant que le Solo n'est pas en vente :
 * `prixSolo` et la colonne `solo` de la grille ne viennent du serveur qu'avec ses prix Stripe posés.
 * - une Free : le Solo à côté du Pro, payé sur la page de Stripe ; avec l'essai sans carte (2026-12-17), « Essayer Solo
 *   7 jours » à la place, d'un appel, et l'essai qui court se dit et se paie dans `EssaiOffre` ;
 * - un Solo : « Passer en Pro maintenant », au prorata, confirmé ;
 * - un Pro : « Passer en Solo à l'échéance », confirmé (ce qu'il perd, et quand). La descente programmée se dit dans la
 *   carte de l'abonnement (`AbonnementPro`), dont « Garder le Pro » annule la résiliation, et la descente avec elle.
 */
export function SoloOffre({ tenantId, vue }: { tenantId: string; vue: VueOffre }) {
  const t = useT();
  const confirmer = useConfirmation();
  const [enCours, setEnCours] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const solo = vue.grille.solo;
  const prix = vue.prixSolo;
  if (!solo || !prix) return null;
  const contactsSolo = solo.limites.contacts;
  const contactsPro = vue.grille.pro.limites.contacts;

  async function geste(cle: string, action: () => Promise<void>): Promise<void> {
    setEnCours(cle);
    setErreur(null);
    try {
      await action();
    } catch (err) {
      setErreur(erreurDeChargement(err, t));
    } finally {
      setEnCours(null);
    }
  }

  /** Le Solo depuis la Free : la page de Stripe, comme le Pro. */
  const payerSolo = (periodicite: 'mois' | 'an') => geste(periodicite, async () => {
    const r = await payerPro(tenantId, periodicite, 'solo');
    window.location.assign(r.url);
  });

  /** L'essai gratuit sans carte du Solo (2026-12-17) : un appel, puis l'offre relue ; rien chez Stripe. */
  const essayerSolo = () => geste('essai', async () => {
    await demarrerEssai(tenantId, 'solo');
    await relireOffre(tenantId);
  });

  /** Le Solo monte au Pro : la différence au prorata, sur la carte de l'abonnement. */
  async function monter(resilie: boolean): Promise<void> {
    // Un Solo résilié qui passe en Pro continue (`monterAuPro`) : la confirmation le dit avant le prélèvement.
    const reprise = resilie ? ` ${t('Votre résiliation programmée est annulée : l’abonnement continue.', 'Your scheduled cancellation is withdrawn: the subscription goes on.')}` : '';
    const ok = await confirmer({
      titre: t('Passer en Pro maintenant', 'Upgrade to Pro now'),
      message: `${t(`Votre espace passe en formule Pro tout de suite${contactsPro !== null ? `, jusqu’à ${contactsPro.toLocaleString('fr-FR')} contacts` : ''}, avec 3 utilisateurs et le numéro WhatsApp fourni inclus. La différence avec le Solo est facturée au prorata, aujourd’hui, sur la carte de votre abonnement.`,
        `Your workspace moves to Pro right away${contactsPro !== null ? `, up to ${contactsPro.toLocaleString(balise('en'))} contacts` : ''}, with 3 users and the provided WhatsApp number included. The difference from Solo is charged pro rata today, on your subscription card.`)}${reprise}`,
      confirmer: t('Passer en Pro', 'Upgrade to Pro'),
    });
    if (!ok) return;
    await geste('montee', async () => {
      const r = await payerPro(tenantId, 'mois', 'pro');
      // La facture du prorata attend son paiement : rien n'est appliqué tant qu'elle n'est pas réglée.
      if (r.montee?.enAttente) {
        window.location.assign(r.url);
        return;
      }
      setFait(t('C’est fait : votre espace passe en formule Pro dans quelques instants.', 'Done: your workspace moves to Pro in a few moments.'));
      await relireOffre(tenantId);
    });
  }

  /** Le Pro descend au Solo à l'échéance : sa résiliation, puis un Solo sur la même carte. */
  // 🔴 Le Solo créé à l'échéance garde la périodicité du Pro (`creerSoloApresDescente`) : un Pro annuel passe au Solo
  // annuel. Le prix annoncé est donc celui de SA période, jamais le mensuel par défaut (rouge de la relecture du lot 2).
  const prixDescente = (periodicite: 'mois' | 'an', locale: 'fr' | 'en'): string => periodicite === 'an'
    ? dire(locale, `${euros(prix!.anCentimes)} HT par an`, `${euros(prix!.anCentimes)} excl. VAT a year`)
    : dire(locale, `${euros(prix!.moisCentimes)} HT par mois`, `${euros(prix!.moisCentimes)} excl. VAT a month`);

  async function descendre(finLe: string | null, periodicite: 'mois' | 'an'): Promise<void> {
    const quand = finLe ? t(`le ${dateLongue(finLe, 'fr')}`, `on ${dateLongue(finLe, 'en')}`) : t('à la fin de votre période', 'at the end of your period');
    const ok = await confirmer({
      titre: t('Passer en Solo à l’échéance', 'Move to Solo at renewal'),
      message: t(`Votre formule Pro continue jusqu’à son échéance, puis votre espace passe en Solo ${quand}, à ${prixDescente(periodicite, 'fr')}, sur la même carte. En Solo : un seul utilisateur (les autres seront suspendus)${contactsSolo !== null ? `, ${contactsSolo.toLocaleString('fr-FR')} contacts` : ''}, 30 jours d’historique, et le numéro WhatsApp fourni redevient payant à part.`,
        `Your Pro plan continues until renewal, then your workspace moves to Solo ${quand}, at ${prixDescente(periodicite, 'en')}, on the same card. On Solo: a single user (the others will be suspended)${contactsSolo !== null ? `, ${contactsSolo.toLocaleString(balise('en'))} contacts` : ''}, 30 days of history, and the provided WhatsApp number is paid separately again.`),
      confirmer: t('Passer en Solo à l’échéance', 'Move to Solo at renewal'),
    });
    if (!ok) return;
    await geste('descente', async () => {
      await payerPro(tenantId, periodicite, 'solo');
      await relireOffre(tenantId);
    });
  }

  const a = vue.abonnement;
  const erreurBloc = erreur && <p className="w-full text-sm text-danger" data-testid="offre-solo-erreur">{erreur}</p>;

  if (vue.offre === 'free' && essaiOffert(vue)) {
    const jours = vue.essai?.joursSolo ?? 7;
    return (
      <section className="flex flex-wrap items-center gap-3 rounded-carte border border-ink-200 bg-white p-5" data-testid={TESTID_CSM.prendreLeSolo}>
        <p className="min-w-0 flex-1 text-sm text-ink-500">
          {t(`La formule Solo ouvre la console (l’Inbox, les scénarios, les statistiques) pour un seul utilisateur${contactsSolo !== null ? `, jusqu’à ${contactsSolo.toLocaleString('fr-FR')} contacts` : ''}. Essai gratuit de ${jours} jours, sans carte.`,
            `Solo unlocks the console (the Inbox, scenarios, statistics) for a single user${contactsSolo !== null ? `, up to ${contactsSolo.toLocaleString(balise('en'))} contacts` : ''}. ${jours}-day free trial, no card needed.`)}
        </p>
        <Bouton onClick={() => void essayerSolo()} enCours={enCours === 'essai'} disabled={enCours !== null} data-testid="offre-solo-essayer">
          {t(`Essayer Solo ${jours} jours`, `Try Solo for ${jours} days`)}
        </Bouton>
        {erreurBloc}
      </section>
    );
  }

  if (vue.offre === 'free') {
    return (
      <section className="flex flex-wrap items-center gap-3 rounded-carte border border-ink-200 bg-white p-5" data-testid={TESTID_CSM.prendreLeSolo}>
        <p className="min-w-0 flex-1 text-sm text-ink-500">
          {t(`La formule Solo ouvre la console (l’Inbox, les scénarios, les statistiques) pour un seul utilisateur${contactsSolo !== null ? `, jusqu’à ${contactsSolo.toLocaleString('fr-FR')} contacts` : ''}.`,
            `Solo unlocks the console (the Inbox, scenarios, statistics) for a single user${contactsSolo !== null ? `, up to ${contactsSolo.toLocaleString(balise('en'))} contacts` : ''}.`)}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Bouton onClick={() => void payerSolo('mois')} enCours={enCours === 'mois'} disabled={enCours !== null} data-testid="offre-solo-mois">
            {t(`Solo mensuel, ${euros(prix.moisCentimes)} HT`, `Solo monthly, ${euros(prix.moisCentimes)} excl. VAT`)}
          </Bouton>
          <Bouton variante="secondaire" onClick={() => void payerSolo('an')} enCours={enCours === 'an'} disabled={enCours !== null} data-testid="offre-solo-an">
            {t(`Solo annuel, ${euros(prix.anCentimes)} HT`, `Solo yearly, ${euros(prix.anCentimes)} excl. VAT`)}
          </Bouton>
        </div>
        {erreurBloc}
      </section>
    );
  }

  // Un Solo payé monte au Pro au prorata de SON abonnement ; un Solo en essai sans carte n'en a pas (`EssaiOffre`).
  if (vue.offre === 'solo' && a) {
    return (
      <section className="flex flex-wrap items-center gap-3 rounded-carte border border-ink-200 bg-white p-5" data-testid="offre-solo-montee">
        <p className="min-w-0 flex-1 text-sm text-ink-500">
          {fait ?? t('Besoin d’un collègue ou de plus de contacts ? La formule Pro les ouvre tout de suite, au prorata de votre période.',
            'Need a teammate or more contacts? Pro opens them right away, pro rata for your current period.')}
        </p>
        {!fait && (
          <Bouton onClick={() => void monter(a.finPrevueLe !== null)} enCours={enCours === 'montee'} disabled={enCours !== null} data-testid="offre-solo-passer-pro">
            {t('Passer en Pro maintenant', 'Upgrade to Pro now')}
          </Bouton>
        )}
        {erreurBloc}
      </section>
    );
  }

  // Un Pro payé, sans fin programmée ni essai : la descente se propose discrètement, sous l'abonnement.
  if (vue.offre === 'pro' && a && a.formule === 'pro' && a.statut === 'actif') {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm text-ink-500" data-testid="offre-solo-descente">
        <span>{t('Un seul utilisateur vous suffit ?', 'Only one user?')}</span>
        <Bouton variante="secondaire" onClick={() => void descendre(a.prochaineEcheanceLe, a.periodicite)} enCours={enCours === 'descente'} disabled={enCours !== null} data-testid="offre-solo-passer-solo">
          {t(`Passer en Solo à l’échéance (${prixDescente(a.periodicite, 'fr')})`, `Move to Solo at renewal (${prixDescente(a.periodicite, 'en')})`)}
        </Bouton>
        {erreurBloc}
      </div>
    );
  }
  return null;
}
