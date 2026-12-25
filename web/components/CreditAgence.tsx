'use client';

import { useState, type FormEvent } from 'react';
import { Bouton } from '@/components/Bouton';
import { MbaNotice } from '@/components/MbaNotice';
import type { CompteAgence, PrixAgence } from '@/lib/api/agence';
import { estPageDePaiement, ouvrirPaiement, retenirDepartPaiement } from '@/lib/api-credit';
import { erreurDeChargement } from '@/lib/http';
import { useT } from '@/lib/i18n';
import { cardCls, inputCls } from '@/lib/ui';

/** Les bornes du serveur (`lireMontant`, `src/stripe/paiement.ts`) : la recharge est un nombre entier de recharges de 5 €. */
const PAS_EUROS = 5;
const MAX_EUROS = 5_000;
const MONTANTS = [15, 50, 100, 200];

function montantSaisi(v: string): number | null {
  const n = Number(v.trim());
  return v.trim() !== '' && Number.isInteger(n) && n >= PAS_EUROS && n <= MAX_EUROS && n % PAS_EUROS === 0 ? n : null;
}

/**
 * LE CRÉDIT D'UNE AGENCE (0389) : ce qu'il lui reste, ce qu'il va manquer, et sa recharge, du montant qu'elle veut. Un seul crédit paie
 * les formules de ses clients, leurs lignes de crédit, ses options et l'IA. 🔴 Le navigateur ne crédite rien : il part chez Stripe.
 */
export function CreditAgence({ tenantId, compte, prix, euros, jour }: {
  tenantId: string;
  compte: CompteAgence;
  prix: PrixAgence;
  euros: (centimes: number) => string;
  jour: (iso: string) => string;
}) {
  const t = useT();
  const [montant, setMontant] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [indisponible, setIndisponible] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const choisi = montantSaisi(montant);
  const { manque, lignes, soldeCentimes } = compte;
  const enFree = [...new Set(lignes.filter((l) => l.sansCredit && l.objet === 'client').map((l) => l.nom ?? ''))].join(', ');

  async function payer(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (choisi === null || enCours) return;
    setEnCours(true);
    setErreur(null);
    try {
      const r = await ouvrirPaiement(tenantId, { euros: choisi });
      if ('indisponible' in r) {
        setIndisponible(true);
        setEnCours(false);
        return;
      }
      if (!estPageDePaiement(r.url)) throw new Error(t('Adresse de paiement invalide.', 'Invalid payment address.'));
      retenirDepartPaiement(Date.now());
      window.location.assign(r.url);
    } catch (err) {
      setErreur(erreurDeChargement(err, t));
      setEnCours(false);
    }
  }

  return (
    <section id="credit" className={`${cardCls} space-y-4`} data-testid="agence-credit">
      <div>
        <h2 className="text-sm font-medium text-ink-500">{t('Votre crédit', 'Your credit')}</h2>
        <p className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-ink-900" data-testid="agence-solde">{euros(soldeCentimes)}</p>
        <p className="mt-1 text-sm text-ink-500">{t('Il paie les formules de vos clients, vos options et l’IA de tous.', 'It pays for your clients’ plans, your options and everyone’s AI.')}</p>
      </div>
      {enFree !== '' && (
        <MbaNotice kind="error" testid="agence-toute-free">
          {t(`Votre crédit ne paie plus la formule de : ${enFree}. Rechargez, elle revient dans la minute.`, `Your credit no longer pays the plan of: ${enFree}. Top up, it comes back within a minute.`)}
        </MbaNotice>
      )}
      {manque !== null && (
        <MbaNotice kind="warning" testid="agence-manque">
          {t(`Il manque ${euros(manque.centimes)} pour le mois qui vient. Sans recharge avant le ${jour(manque.le)}, des clients passent en Free ce jour-là.`,
            `You are ${euros(manque.centimes)} short for the coming month. Without a top-up before ${jour(manque.le)}, some clients move to Free that day.`)}
        </MbaNotice>
      )}
      {indisponible ? (
        <p className="text-sm text-ink-500" data-testid="credit-indisponible">
          {t('La recharge en ligne n’est pas encore disponible. Écrivez-nous depuis le Support.', 'Online top-up is not available yet. Write to us from Support.')}
        </p>
      ) : (
        <form onSubmit={(e) => { void payer(e); }} className="space-y-2">
          <label htmlFor="agence-montant" className="block text-sm font-medium text-ink-900">{t('Recharger, en euros HT', 'Top up, in euros excl. VAT')}</label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-28"><input id="agence-montant" inputMode="numeric" value={montant} onChange={(e) => setMontant(e.target.value)} className={inputCls} data-testid="agence-montant" /></div>
            {MONTANTS.map((m) => (
              <Bouton key={m} type="button" variante="secondaire" taille="petite" onClick={() => setMontant(String(m))} data-testid={`agence-montant-${m}`}>{euros(m * 100)}</Bouton>
            ))}
            <Bouton type="submit" enCours={enCours} disabled={enCours || choisi === null} data-testid="agence-recharger">{t('Recharger', 'Top up')}</Bouton>
          </div>
          {montant.trim() !== '' && choisi === null && (
            <p className="text-sm text-danger" data-testid="agence-montant-refus">{t(`De 5 en 5 €, jusqu’à ${euros(MAX_EUROS * 100)}.`, `In steps of €5, up to ${euros(MAX_EUROS * 100)}.`)}</p>
          )}
          <p className="text-sm text-ink-700" data-testid="agence-credit-regle">
            {t(`Votre premier client en Solo coûte ${euros(prix.premier.solo)} par mois, les suivants ${euros(prix.solo)}. Chargez ce que vous voulez : il faut ${euros(prix.premier.solo)} pour démarrer le premier, et rien si tous vos clients sont en Free.`,
              `Your first client on Solo costs ${euros(prix.premier.solo)} per month, the next ones ${euros(prix.solo)}. Add what you want: you need ${euros(prix.premier.solo)} to start the first one, and nothing if all your clients are on Free.`)}
          </p>
          <p className="text-xs text-ink-500">
            {t('TVA en plus. Vous payez sur la page de Stripe, qui vous envoie la facture. Le crédit n’expire pas.', 'Plus VAT. You pay on Stripe’s page, which sends you the invoice. The credit does not expire.')}
          </p>
        </form>
      )}
      {erreur && <MbaNotice kind="error" testid="agence-recharge-erreur">{erreur}</MbaNotice>}
    </section>
  );
}
