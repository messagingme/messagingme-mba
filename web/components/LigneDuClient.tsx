'use client';

import { useState } from 'react';
import { Bouton } from '@/components/Bouton';
import { useConfirmation } from '@/components/Confirmation';
import { MbaNotice } from '@/components/MbaNotice';
import { RefusAgence } from '@/components/RefusAgence';
import { estPageDePaiement } from '@/lib/api-credit';
import type { OffreWhatsapp } from '@/lib/api-credit-whatsapp';
import { annoncerClientRegle } from '@/lib/api-csm';
import { choisirLigneClient, rechargerLigneClient, type ClientAgence, type LigneAVendre } from '@/lib/api/clients';
import { dayLabel } from '@/lib/day';
import { useLocale, useT } from '@/lib/i18n';

/**
 * QUI PAIE LES MESSAGES D'UN CLIENT À META (0386) : lui, avec sa carte chez Meta, ou l'agence, par la ligne de crédit qu'elle prend pour
 * lui (son mois se débite de son crédit) et dont elle recharge les messages avec sa carte. 🔴 Elle se prend AVANT de connecter le numéro : Meta refuse d'y passer un numéro déjà connecté avec une
 * carte. Arrêtée, elle finit le mois payé, puis ce numéro n'envoie plus rien : l'écran le dit avant le clic.
 */
export function LigneDuClient({ tenantId, client: c, ligne, retour, lecture, bloque, aCoteDuPanneau, euros, relire }: {
  tenantId: string;
  client: ClientAgence;
  ligne: LigneAVendre;
  /** De retour de la page de paiement d'une recharge de ce client. */
  retour: 'recu' | 'abandon' | null;
  /** Agence suspendue ou geste en cours ailleurs : rien ne se modifie. */
  lecture: boolean;
  bloque: boolean;
  /** La fiche ouverte par le CSM : sa confirmation laisse voir le panneau. */
  aCoteDuPanneau: boolean;
  euros: (micro: number) => string;
  relire: () => Promise<void>;
}) {
  const t = useT();
  const { locale } = useLocale();
  const confirmer = useConfirmation();
  const [enCours, setEnCours] = useState<OffreWhatsapp | 'choix' | null>(null);
  const [erreur, setErreur] = useState<unknown>(null);
  if (!c.ligne) return null;

  const { etat, jusquAu, numeroDessus, sansCredit = false } = c.ligne;
  const prix = euros(ligne.prixCentimes * 10_000);
  const fin = jusquAu === null ? null : dayLabel(jusquAu, locale);
  const connecte = c.numero !== null && c.numero.etat !== 'delie';
  /** Son numéro est connecté, sans être sur la ligne : il paie avec sa carte, et n'y passera plus. */
  const avecSaCarte = connecte && !numeroDessus;

  async function choisir(prise: boolean): Promise<void> {
    const oui = await confirmer({ ...(prise ? {
      titre: t(`Payer les messages de ${c.nom}`, `Pay for the messages of ${c.nom}`),
      message: t(`${prix} HT par mois, débités de votre crédit dès que son numéro est connecté, plus ses messages, que vous rechargez à part. Tout mois entamé est dû. Ce numéro ne pourra pas garder l’application WhatsApp Business.`,
        `${prix} per month, excl. VAT, taken from your credit once their number is connected, plus their messages, which you top up separately. Any month started is due. This number will not be able to keep the WhatsApp Business app.`),
      confirmer: t('Prendre la ligne de crédit', 'Take the credit line'),
    } : {
      titre: t(`Arrêter la ligne de crédit de ${c.nom}`, `Stop the credit line of ${c.nom}`),
      message: numeroDessus
        ? t('Le mois entamé est dû : elle marche jusqu’à la fin de son mois. Ensuite, ce numéro n’envoie plus aucun message, réponses comprises, tant que vous ne la reprenez pas.',
          'The month started is due: it works until the end of its month. After that, this number sends no message at all, replies included, until you take it again.')
        : connecte ? t('Son numéro ne passe pas par elle : elle s’arrête tout de suite, sans rien payer.', 'Their number does not go through it: it stops right away, with nothing to pay.')
        : t('Son numéro n’est pas encore connecté : elle s’arrête tout de suite, sans rien payer.', 'Their number is not connected yet: it stops right away, with nothing to pay.'),
      confirmer: t('Arrêter la ligne de crédit', 'Stop the credit line'),
    }), aCoteDuPanneau });
    if (!oui) return;
    setEnCours('choix');
    setErreur(null);
    try {
      await choisirLigneClient(tenantId, c.id, prise);
      await relire();
      annoncerClientRegle({ client: c.id, formule: null, phrase: prise ? t('C’est confirmé : la ligne de crédit de ce client est prise.', 'Confirmed: this client’s credit line is on.')
        : t('C’est confirmé : la ligne de crédit de ce client est arrêtée.', 'Confirmed: this client’s credit line is stopped.') });
    } catch (err) {
      setErreur(err);
    } finally {
      setEnCours(null);
    }
  }

  async function recharger(offre: OffreWhatsapp): Promise<void> {
    setEnCours(offre);
    setErreur(null);
    try {
      const { url } = await rechargerLigneClient(tenantId, c.id, offre);
      if (!estPageDePaiement(url)) throw new Error(t('Adresse de paiement invalide.', 'Invalid payment address.'));
      window.location.assign(url);
    } catch (err) {
      setErreur(err);
      setEnCours(null);
    }
  }

  const occupe = bloque || enCours !== null;
  const bouton = (prise: boolean, texte: string) => !lecture && (
    <Bouton variante="secondaire" taille="petite" disabled={occupe} enCours={enCours === 'choix'} onClick={() => { void choisir(prise); }} data-testid={`client-ligne-${prise ? 'prendre' : 'arreter'}-${c.id}`}>{texte}</Bouton>
  );

  return (
    <div className="space-y-2 py-3" data-testid={`client-ligne-${c.id}`} data-etat={etat ?? 'aucune'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <dt className="text-xs text-ink-500">{t('Qui paie ses messages à Meta', 'Who pays Meta for their messages')}</dt>
          <dd className="text-ink-900">
            {sansCredit && numeroDessus ? <span className="text-danger-700">{t('Personne : votre crédit ne paie plus la ligne de crédit, plus aucun message ne part. Rechargez, elle repart seule', 'Nobody: your credit no longer pays the credit line, no message goes out. Top up, it restarts by itself')}</span>
              : etat !== null && !avecSaCarte ? t('Vous, par la ligne de crédit', 'You, through the credit line')
              : numeroDessus ? <span className="text-danger-700">{t('Personne : la ligne de crédit est arrêtée, plus aucun message ne part', 'Nobody: the credit line is stopped, no message goes out')}</span>
              : t('Votre client, avec sa carte chez Meta', 'Your client, with their card at Meta')}
          </dd>
        </div>
        {etat === 'prise' ? bouton(false, t('Arrêter', 'Stop'))
          : (etat === 'arretee' || numeroDessus) && ligne.enVente && c.formule === 'pro' ? bouton(true, t('Reprendre', 'Resume'))
          : ligne.enVente && c.formule === 'pro' && !avecSaCarte && bouton(true, t('Payer à sa place', 'Pay for them'))}
      </div>
      {etat === null && !numeroDessus && ligne.enVente && (
        <p className="text-ink-500" data-testid={`client-ligne-regle-${c.id}`}>
          {avecSaCarte
            ? t('La ligne de crédit se prend avant de connecter le numéro : le sien l’est déjà.', 'The credit line has to be taken before the number is connected: theirs already is.')
            : c.formule === 'pro'
              ? t(`Vous pouvez payer à sa place, par une ligne de crédit : ${prix} HT par mois, à choisir avant qu’il connecte son numéro.`,
                `You can pay for them, through a credit line: ${prix} per month, excl. VAT, to choose before they connect their number.`)
              : t(`En Pro, vous pouvez payer à sa place, par une ligne de crédit : ${prix} HT par mois, à choisir avant qu’il connecte son numéro.`,
                `On Pro, you can pay for them, through a credit line: ${prix} per month, excl. VAT, to choose before they connect their number.`)}
        </p>
      )}
      {etat === null && numeroDessus && c.formule !== 'pro' && ligne.enVente && (
        <p className="text-ink-500" data-testid={`client-ligne-repasser-${c.id}`}>{t('Repassez ce client en Pro pour reprendre la ligne de crédit.', 'Move this client back to Pro to take the credit line again.')}</p>
      )}
      {etat === 'arretee' && (
        <p className="text-alerte-700" data-testid={`client-ligne-fin-${c.id}`}>
          {t(`Arrêtée : elle marche jusqu’au ${fin}. Ensuite, ce numéro n’envoie plus aucun message, et le solde qui reste attend que vous la repreniez.`,
            `Stopped: it works until ${fin}. After that, this number sends no message at all, and what is left of the balance waits for you to take it again.`)}
        </p>
      )}
      {etat === 'prise' && avecSaCarte && (
        <p className="text-alerte-700" data-testid={`client-ligne-a-cote-${c.id}`}>
          {t('Son numéro est connecté avec sa propre carte chez Meta : la ligne de crédit ne paie pas ses messages, et elle ne vous est pas débitée. Vous pouvez l’arrêter.',
            'Their number is connected with their own card at Meta: the credit line does not pay for their messages, and you are not charged for it. You can stop it.')}
        </p>
      )}
      {etat === 'prise' && !connecte && !numeroDessus && (
        <p className="text-ink-700" data-testid={`client-ligne-suite-${c.id}`}>
          {t('Votre client peut connecter son numéro, sans carte chez Meta. Son mois commence ce jour-là, et ses messages se rechargent ensuite ici.',
            'Your client can connect their number, with no card at Meta. Its month starts that day, and their messages are then topped up here.')}
        </p>
      )}
      {retour === 'recu' && <MbaNotice kind="success" testid="client-recharge-recue">{t('Paiement reçu : le solde se met à jour en quelques secondes.', 'Payment received: the balance updates in a few seconds.')}</MbaNotice>}
      {retour === 'abandon' && <MbaNotice kind="warning" testid="client-recharge-abandon">{t('Paiement abandonné : rien n’a été débité.', 'Payment cancelled: nothing was charged.')}</MbaNotice>}
      {etat !== null && numeroDessus && (
        <>
          <p className={c.creditMessagesMicroEur > 0 ? 'text-ink-700' : 'text-danger-700'} data-testid={`client-ligne-solde-${c.id}`}>
            {c.creditMessagesMicroEur > 0
              ? t(`Solde : ${euros(c.creditMessagesMicroEur)}. À zéro, plus aucun message ne part, réponses comprises.`, `Balance: ${euros(c.creditMessagesMicroEur)}. At zero, no message goes out, replies included.`)
              : t('Solde à zéro : plus aucun message ne part, réponses comprises. Rechargez pour qu’ils repartent.', 'Balance at zero: no message goes out, replies included. Top up to send again.')}
          </p>
          {!lecture && (
            <div className="flex flex-wrap gap-2">
              {ligne.recharges.map(({ offre, htCentimes }) => (
                <Bouton key={offre} variante="secondaire" taille="petite" disabled={occupe} enCours={enCours === offre} onClick={() => { void recharger(offre); }} data-testid={`client-recharge-${offre}`}>
                  {t(`Recharger ${euros(htCentimes * 10_000)} HT`, `Top up ${euros(htCentimes * 10_000)} excl. VAT`)}
                </Bouton>
              ))}
            </div>
          )}
        </>
      )}
      <RefusAgence erreur={erreur} testid={`client-ligne-erreur-${c.id}`} />
    </div>
  );
}
