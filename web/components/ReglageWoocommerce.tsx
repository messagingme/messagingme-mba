'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useLocale, useT } from '@/lib/i18n';
import { formatDate } from '@/lib/day';
import { inputCls } from '@/lib/ui';
import { Bouton } from '@/components/Bouton';
import { useConfirmation } from '@/components/Confirmation';
import { HorsOffre } from '@/components/HorsOffre';
import { routeInconnue } from '@/lib/canaux-services';
import { useFermeture } from '@/lib/use-offre';
import { TEXTE_ATTESTATION_SHOPIFY } from '@/lib/partage/shopify-messages';
import { attesterWoo, debrancherWoo, demanderBranchementWoo, lireWoo, type EtatWooVue } from '@/lib/api-woocommerce';
import { ShopifyRattrapage } from '@/components/ShopifyRattrapage';
import { TESTID_CSM } from '@/lib/partage/cibles-console';

/** Tant qu'une demande est en cours (le marchand chez WordPress, puis la finalisation), la carte se relit à ce rythme. */
const RELIRE_MS = 3_000;

/**
 * LE VOLET « WOOCOMMERCE » DE TOOLS > INTÉGRATIONS (lot 1 du plan `2026-12-05-woocommerce-lot-1-branchement.md`, tâche 7 ;
 * les routes : `src/http/woocommerce.ts`). Brancher, c'est donner l'adresse de la boutique, puis cliquer « Approuver »
 * dans son WordPress : le lien ouvre l'écran dans CET onglet, et WordPress ramène ici (`#integration-woocommerce`).
 *
 * Pro et au-delà (fonction `console`) ; la Free branchera par Claude Code (lot 2). Aucune clé ne revient du serveur.
 * WordPress ajoute `success` et `user_id` (le jeton, déjà servi) à l'adresse de retour : la carte les retire de la barre
 * d'adresse et de l'historique dès qu'elle les lit. Rien quand l'API est plus ancienne que l'écran (404 du routeur).
 */
export function ReglageWoocommerce({ tenantId }: { tenantId: string }) {
  const t = useT();
  const ferme = useFermeture(tenantId, 'console');
  if (ferme === undefined) return <p className="text-sm text-ink-500">{t('Lecture…', 'Loading…')}</p>;
  if (ferme) return <HorsOffre fonction="console" vue={ferme} />;
  return <WooOuvert tenantId={tenantId} />;
}

function WooOuvert({ tenantId }: { tenantId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const confirmer = useConfirmation();
  const [vue, setVue] = useState<EtatWooVue | null | 'absente' | 'erreur'>(null);
  const [adresse, setAdresse] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<{ genre: 'ok' | 'erreur'; texte: string } | null>(null);

  const relire = useCallback(() => lireWoo(tenantId)
    .then((v) => setVue(v))
    .catch((e: unknown) => setVue(routeInconnue(e) ? 'absente' : 'erreur')), [tenantId]);
  useEffect(() => { void relire(); }, [relire]);

  // Le retour de WordPress : `success` lu une fois, puis retiré de l'adresse avec le jeton.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('success') && !url.searchParams.has('user_id')) return;
    if (url.searchParams.get('success') === '0') {
      setMessage({ genre: 'erreur', texte: t('L’accès n’a pas été approuvé dans WordPress : la boutique n’est pas branchée.', 'Access was not approved in WordPress: the store is not connected.') });
    }
    url.searchParams.delete('success');
    url.searchParams.delete('user_id');
    window.history.replaceState(null, '', url.toString());
  }, [t]);

  const demande = vue !== null && vue !== 'absente' && vue !== 'erreur' ? vue.demande : null;
  useEffect(() => {
    if (!demande?.enCours) return undefined;
    const minuterie = window.setTimeout(() => { void relire(); }, RELIRE_MS);
    return () => window.clearTimeout(minuterie);
  }, [demande, relire]);

  if (vue === 'absente') return null;
  const echec = (e: unknown, repli: string) => setMessage({ genre: 'erreur', texte: e instanceof Error ? e.message : repli });

  const brancher = async () => {
    setEnCours(true);
    setMessage(null);
    try {
      const { lien } = await demanderBranchementWoo(tenantId, adresse.trim());
      window.location.assign(lien);
    } catch (e: unknown) {
      echec(e, t('Branchement impossible', 'Unable to connect'));
      setEnCours(false);
    }
  };

  const debrancher = async () => {
    if (!(await confirmer({ titre: t('Débrancher WooCommerce', 'Disconnect WooCommerce'), message: t(
      'Débrancher la boutique ? Ses commandes ne remonteront plus dans cet espace. Les fiches gardent ce qu’elles ont reçu.',
      'Disconnect the store? Its orders will no longer reach this workspace. Contacts keep what they already received.',
    ), confirmer: t('Débrancher', 'Disconnect') }))) return;
    setEnCours(true);
    setMessage(null);
    try {
      const { cleARevoquer } = await debrancherWoo(tenantId);
      await relire();
      setMessage({ genre: 'ok', texte: cleARevoquer
        ? t(
          `La boutique est débranchée. Supprimez aussi sa clé dans WordPress : WooCommerce > Réglages > Avancé > API REST, la clé « ${cleARevoquer} ».`,
          `The store is disconnected. Also delete its key in WordPress: WooCommerce > Settings > Advanced > REST API, the key "${cleARevoquer}".`,
        )
        : t('La boutique est débranchée.', 'The store is disconnected.') });
    } catch (e: unknown) {
      echec(e, t('Débranchement impossible', 'Unable to disconnect'));
    } finally {
      setEnCours(false);
    }
  };

  const attester = async (coche: boolean) => {
    setEnCours(true);
    setMessage(null);
    try {
      await attesterWoo(tenantId, coche, locale === 'en' ? 'en' : 'fr');
      await relire();
    } catch (e: unknown) {
      echec(e, t('Attestation impossible', 'Unable to record the attestation'));
    } finally {
      setEnCours(false);
    }
  };

  const v = vue !== null && vue !== 'erreur' ? vue : null;
  const corps = (() => {
    if (vue === null) return <p className="text-sm text-ink-500">{t('Lecture…', 'Loading…')}</p>;
    if (v === null) return <p className="text-sm text-ink-500">{t('État inconnu : la lecture a échoué.', 'Unknown state: the read failed.')}</p>;
    if (!v.branchable) {
      return (
        <p className="text-sm text-ink-500" data-testid="woocommerce-indisponible">
          {t('Le branchement d’une boutique WooCommerce n’est pas disponible sur cette instance.', 'Connecting a WooCommerce store is not available on this instance.')}
        </p>
      );
    }
    const b = v.boutique !== null && v.boutique.etat === 'connectee' ? v.boutique : null;
    if (b !== null) {
      return (
        <div className="space-y-3" data-testid="woocommerce-boutique">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink-900">{b.nom ?? b.adresse}</p>
              <p className="text-xs text-ink-500">
                {b.adresse}{b.brancheeLe ? ` · ${t(`branchée le ${formatDate(b.brancheeLe, locale)}`, `connected on ${formatDate(b.brancheeLe, locale)}`)}` : ''}
              </p>
            </div>
            <Bouton type="button" taille="petite" variante="secondaire" disabled={enCours} onClick={() => void debrancher()} data-testid={TESTID_CSM.wooDebrancher}>
              {t('Débrancher', 'Disconnect')}
            </Bouton>
          </div>
          <p className="text-sm">
            <Link href="/automations/woocommerce" className="text-brand-600 hover:underline" data-testid="woocommerce-automations">
              {t('Régler les messages de commande', 'Set up the order messages')}
            </Link>
          </p>
          <p className="text-sm text-ink-700" data-testid="woocommerce-webhooks">
            {b.webhooksOk
              ? t('Les commandes de la boutique arrivent à Messaging Me.', 'The store’s orders reach Messaging Me.')
              : t(
                'La boutique est branchée, mais ses événements de commande ne sont pas encore abonnés : ils se rétablissent dans le quart d’heure.',
                'The store is connected, but its order events are not subscribed yet: they are restored within fifteen minutes.',
              )}
          </p>
          <label className="flex items-start gap-2 text-sm text-ink-900" data-testid="woocommerce-attestation">
            <input type="checkbox" className="mt-1" checked={v.attestation?.coche === true} disabled={enCours}
              onChange={(e) => void attester(e.target.checked)} />
            <span>{TEXTE_ATTESTATION_SHOPIFY[locale === 'en' ? 'en' : 'fr']}</span>
          </label>
          {/* Le rattrapage des commandes passées (lot 3) : le même écran que Shopify, sur les routes de cette carte. */}
          <ShopifyRattrapage tenantId={tenantId} plateforme="woocommerce" onLance={(texte) => setMessage({ genre: 'ok', texte })} />
        </div>
      );
    }
    return (
      <div className="space-y-3" data-testid="woocommerce-formulaire">
        {demande?.enCours && (
          <p className="text-sm text-ink-700" data-testid="woocommerce-en-cours">
            {t(
              'Branchement en cours : approuvez l’accès dans votre WordPress, la carte se met à jour seule.',
              'Connection in progress: approve the access in your WordPress, this card updates by itself.',
            )}
          </p>
        )}
        {demande !== null && !demande.enCours && demande.echec && (
          <p className="rounded-controle border border-danger-500 px-3 py-2 text-sm text-danger" data-testid="woocommerce-echec">{demande.echec}</p>
        )}
        <label className="block text-sm text-ink-900">
          {t('Adresse de la boutique', 'Store address')}
          <input
            type="url" inputMode="url" placeholder="https://maboutique.fr" value={adresse} disabled={enCours}
            onChange={(e) => setAdresse(e.target.value)} data-testid="woocommerce-adresse" className={`${inputCls} mt-1`}
          />
          <span className="mt-1 block text-xs text-ink-500">
            {t(
              'Vous serez conduit à votre WordPress : connectez-vous en administrateur, puis cliquez « Approuver ». L’écran nomme cet espace.',
              'You will be taken to your WordPress: log in as an administrator, then click "Approve". The screen names this workspace.',
            )}
          </span>
        </label>
        <Bouton type="button" taille="petite" disabled={enCours || adresse.trim() === ''} onClick={() => void brancher()} data-testid="woocommerce-brancher">
          {t('Brancher la boutique', 'Connect the store')}
        </Bouton>
      </div>
    );
  })();

  return (
    <div className="space-y-4" data-testid="integration-woocommerce">
      <p className="text-sm text-ink-700">
        {t(
          'Branchez votre boutique WooCommerce par l’écran « Approuver » de votre WordPress, sans rien installer. Vos clients reçoivent ensuite sur WhatsApp la confirmation de leur commande payée, puis l’avis d’expédition.',
          'Connect your WooCommerce store through the "Approve" screen of your WordPress, with nothing to install. Your customers then receive on WhatsApp the confirmation of their paid order, then the shipping notice.',
        )}
      </p>
      {corps}
      {message && (
        <p className={`text-sm ${message.genre === 'ok' ? 'text-ink-700' : 'text-danger'}`} data-testid="woocommerce-message">{message.texte}</p>
      )}
    </div>
  );
}
