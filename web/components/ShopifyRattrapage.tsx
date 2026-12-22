'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useT } from '@/lib/i18n';
import { formatDate } from '@/lib/day';
import { Modale } from '@/components/Modale';
import { Bouton } from '@/components/Bouton';
import { LigneShopify } from '@/components/LigneShopify';
import { routeInconnue } from '@/lib/canaux-services';
import { apercuRattrapageShopify, lancerRattrapageShopify, lireRattrapageShopify } from '@/lib/api-shopify';
import { apercuRattrapageWoo, lancerRattrapageWoo, lireRattrapageWoo } from '@/lib/api-woocommerce';
import type { ApercuRepriseVue, RepriseShopifyVue } from '@/lib/partage/reprise-shopify';
import { TESTID_CSM } from '@/lib/partage/cibles-console';

/**
 * La plateforme de la boutique (lot 3 de WooCommerce) : le MÊME écran, sur les routes de sa carte. Shopify garde ses
 * identifiants de test d'avant ; WooCommerce prend les siens.
 */
export type PlateformeRattrapage = 'shopify' | 'woocommerce';
const API = {
  shopify: { apercu: apercuRattrapageShopify, lancer: lancerRattrapageShopify, lire: lireRattrapageShopify },
  woocommerce: { apercu: apercuRattrapageWoo, lancer: lancerRattrapageWoo, lire: lireRattrapageWoo },
} as const;
const NOM: Readonly<Record<PlateformeRattrapage, string>> = { shopify: 'Shopify', woocommerce: 'WooCommerce' };

/** Une reprise qui tourne encore : la carte la relit à ce rythme, jusqu'à sa fin. */
const RELECTURE_MS = 10_000;

/**
 * Un nombre et son nom accordés : le français garde le singulier jusqu'à 1, l'anglais seulement à 1. Les deux formes de
 * chaque langue sont données entières, l'accord touchant parfois plusieurs mots (« commande payée créée »).
 */
function useNombre() {
  const t = useT();
  return (n: number, fr: readonly [string, string], en: readonly [string, string]): string =>
    `${n} ${t(n > 1 ? fr[1] : fr[0], n === 1 ? en[0] : en[1])}`;
}

/**
 * LE RATTRAPAGE DES COMMANDES (segments Shopify enrichis, lots 5, 5b et 7a), dans la carte Shopify :
 * l'état de la dernière reprise, puis un aperçu qui compte sans rien écrire, et le lancement. Les mêmes fonctions que
 * `preview_shopify_order_history` et `import_shopify_order_history` (`src/shopify/reprise.ts`) : depuis le lot 5b, la
 * fiche de l'acheteur au mobile utilisable qui n'en a pas est créée, consentante sur la foi de l'attestation, dans les
 * places de l'offre, et l'aperçu prévient quand elles en prendraient les dernières (`remplitLesPlaces`) ; aucun message
 * ne part.
 *
 * 🔴 UNE API PLUS ANCIENNE (404 du routeur) : rien n'est montré, le bouton appellerait une route qui n'existe pas. Une
 * lecture en panne garde ce qui était affiché, et la relecture continue tant que la reprise tourne. 🔴 Une API d'avant le
 * lot 5b ne crée aucune fiche et n'en rend pas les comptes (`fichesACreer`, `fichesCreees`) : sans eux, l'écran garde le
 * texte du lot 5, jamais une création promise qu'elle ne ferait pas.
 */
export function ShopifyRattrapage({ tenantId, onLance, plateforme = 'shopify' }: {
  tenantId: string; onLance: (texte: string) => void; plateforme?: PlateformeRattrapage;
}) {
  const t = useT();
  const nombre = useNombre();
  const { locale } = useLocale();
  const [reprise, setReprise] = useState<RepriseShopifyVue | null | 'absente'>(null);
  const [ouvert, setOuvert] = useState(false);
  /** Un tour de relecture de plus : relancé à chaque lecture, même en panne, tant que la reprise tourne. */
  const [tour, setTour] = useState(0);

  const relire = useCallback(() => API[plateforme].lire(tenantId)
    .then(setReprise)
    .catch((e: unknown) => { if (routeInconnue(e)) setReprise('absente'); })
    .finally(() => setTour((n) => n + 1)), [tenantId, plateforme]);

  useEffect(() => { void relire(); }, [relire]);
  const r = reprise !== null && reprise !== 'absente' ? reprise : null;
  const vivante = r !== null && (r.statut === 'en_attente' || r.statut === 'en_cours') && !r.interrompue;
  useEffect(() => {
    if (!vivante) return undefined;
    const minuterie = setTimeout(() => { void relire(); }, RELECTURE_MS);
    return () => clearTimeout(minuterie);
  }, [vivante, tour, relire]);

  if (reprise === 'absente') return null;
  const date = (iso: string) => formatDate(iso, locale);
  const comptes = r?.comptes;
  // Les fiches créées (lot 5b), pendant que le rattrapage tourne : dites seulement par une API qui les compte. Terminé, la
  // carte ne dit plus que sa date (Julien, 2026-11-26) : le bilan se lit dans l'aperçu du prochain.
  const creees = comptes?.fichesCreees === undefined
    ? ''
    : `, ${nombre(comptes.fichesCreees, ['fiche d’acheteur créée', 'fiches d’acheteurs créées'], ['buyer record created', 'buyer records created'])}`;

  return (
    <div data-testid={TESTID_CSM.rattrapage(plateforme)}>
      <LigneShopify
        libelle={r === null
          ? t(
            'Les commandes payées avant le branchement n’entrent pas dans vos segments : rattrapez-les.',
            'Orders paid before the connection are not in your segments: catch them up.',
          )
          : t('Le rattrapage des commandes passées', 'The catch-up of past orders')}
        bouton={(
          <Bouton type="button" taille="petite" variante="secondaire" className="w-full" disabled={vivante} onClick={() => setOuvert(true)} data-testid={`integration-${plateforme}-rattraper`}>
            {r === null ? t('Rattraper', 'Catch up') : t('Relancer', 'Run again')}
          </Bouton>
        )}
        detail={r !== null && comptes && (
        <p className={r.statut === 'refuse' || r.statut === 'erreur' || r.interrompue ? 'text-danger' : 'text-ink-500'} data-testid={`integration-${plateforme}-rattrapage-etat`}>
          {r.interrompue
            ? t(`Le rattrapage lancé le ${date(r.commenceLe)} s’est interrompu : relancez-le.`, `The catch-up started on ${date(r.commenceLe)} stopped: run it again.`)
            : vivante
              ? `${t(`En cours, lancé le ${date(r.commenceLe)} : `, `Running, started on ${date(r.commenceLe)}: `)}${nombre(comptes.lues, ['commande lue', 'commandes lues'], ['order read', 'orders read'])}, ${nombre(comptes.rattachees, ['rattachée à une fiche', 'rattachées à une fiche'], ['attached to a record', 'attached to a record'])}${creees}.`
              : r.statut === 'termine'
                ? t(`Dernier rattrapage le ${date(r.finiLe ?? r.commenceLe)}`, `Last catch-up on ${date(r.finiLe ?? r.commenceLe)}`)
                : t(`Arrêté : ${r.erreur ?? 'raison inconnue'}`, `Stopped: ${r.erreur ?? t('raison inconnue', 'unknown reason')}`)}
          </p>
        )}
      />
      {ouvert && (
        <ApercuRattrapage
          tenantId={tenantId}
          plateforme={plateforme}
          onClose={() => setOuvert(false)}
          onLance={(lancee) => {
            setOuvert(false);
            setReprise(lancee);
            onLance(t(
              'Rattrapage lancé : il tourne en arrière-plan, la carte dit où il en est.',
              'Catch-up started: it runs in the background, the card tells where it stands.',
            ));
          }}
        />
      )}
    </div>
  );
}

function ApercuRattrapage({ tenantId, plateforme, onClose, onLance }: {
  tenantId: string;
  plateforme: PlateformeRattrapage;
  onClose: () => void;
  onLance: (reprise: RepriseShopifyVue) => void;
}) {
  const t = useT();
  const nombre = useNombre();
  const { locale } = useLocale();
  const [apercu, setApercu] = useState<ApercuRepriseVue | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    API[plateforme].apercu(tenantId)
      .then((a) => { if (vivant) setApercu(a); })
      .catch((e: unknown) => { if (vivant) setErreur(e instanceof Error ? e.message : t('Lecture impossible', 'Unable to read')); });
    return () => { vivant = false; };
  }, [tenantId, plateforme, t]);

  const lancer = async (): Promise<void> => {
    setEnCours(true);
    setErreur(null);
    try {
      onLance(await API[plateforme].lancer(tenantId));
    } catch (e: unknown) {
      setErreur(e instanceof Error ? e.message : t('Lancement impossible', 'Unable to start'));
    } finally {
      setEnCours(false);
    }
  };

  const rienALire = apercu !== null && apercu.complet && apercu.lues === 0;
  // Une API du lot 5b compte les fiches qu'elle créerait ; une plus ancienne n'en crée aucune, et l'écran le dit.
  const fichesACreer = apercu?.fichesACreer;
  const horsPlafond = apercu?.horsPlafond ?? 0;
  const places = apercu?.placesLibres ?? null;
  const nom = NOM[plateforme];
  // Les identifiants de la modale : ceux de Shopify d'avant le lot 3, ou ceux de WooCommerce.
  const id = (suffixe: string) => `${plateforme}-rattrapage${suffixe}`;
  return (
    <Modale
      titre={t('Rattraper les commandes passées', 'Catch up past orders')}
      taille="moyenne"
      testId={id('')}
      onClose={onClose}
      pied={apercu !== null && !rienALire ? (
        <Bouton type="button" onClick={() => void lancer()} enCours={enCours} disabled={enCours} data-testid={id('-lancer')}>
          {t('Lancer le rattrapage', 'Start the catch-up')}
        </Bouton>
      ) : undefined}
    >
      <div className="space-y-3 text-sm">
        {apercu === null && erreur === null && <p className="text-ink-500">{t('Lecture des commandes de la boutique…', 'Reading the store orders…')}</p>}
        {apercu !== null && (
          <>
            <ul className="space-y-1 text-ink-900" data-testid={id('-apercu')}>
              <li className="font-medium">
                {nombre(apercu.lues, ['commande payée créée', 'commandes payées créées'], ['paid order created', 'paid orders created'])}
                {t(` depuis le ${formatDate(apercu.fenetreDebut, locale)}`, ` since ${formatDate(apercu.fenetreDebut, locale)}`)}
              </li>
              <li className="text-ink-500">
                {t('dont ', 'of which ')}
                {nombre(apercu.deja, ['déjà connue : elle reçoit ses produits s’il lui en manque', 'déjà connues : elles reçoivent leurs produits s’il leur en manque'], ['already known: it gets its products if any are missing', 'already known: they get their products if any are missing'])}
              </li>
              <li className="font-medium">{t(`${apercu.rattachables} à rattacher à une fiche de vos contacts`, `${apercu.rattachables} to attach to a record of your contacts`)}</li>
              {fichesACreer !== undefined && fichesACreer > 0 && (
                <li className="font-medium" data-testid={id('-fiches')}>
                  {nombre(
                    fichesACreer,
                    [`fiche d’acheteur à créer : consentante sur la foi de votre attestation, étiquetée « ${nom} »`, `fiches d’acheteurs à créer : consentantes sur la foi de votre attestation, étiquetées « ${nom} »`],
                    [`buyer record to create: opted in on the strength of your attestation, tagged “${nom}”`, `buyer records to create: opted in on the strength of your attestation, tagged “${nom}”`],
                  )}
                  {places !== null && t(` (votre offre laisse ${places} place${places > 1 ? 's' : ''})`, ` (your plan leaves ${places} place${places === 1 ? '' : 's'})`)}
                </li>
              )}
              {apercu.remplitLesPlaces === true && (
                <li className="text-danger" data-testid={id('-places')}>
                  {t(
                    apercu.complet
                      ? 'Ces fiches prendraient les dernières places de votre offre : ensuite, un nouveau client qui vous écrirait le premier n’entrerait plus.'
                      : 'Le rattrapage pourrait prendre les dernières places de votre offre : ensuite, un nouveau client qui vous écrirait le premier n’entrerait plus.',
                    'These records would take the last places of your plan: after that, a new customer writing to you first could no longer get in.',
                  )}
                </li>
              )}
              {horsPlafond > 0 && (
                <li className="text-danger" data-testid={id('-plafond')}>
                  {nombre(horsPlafond, ['au-delà de la limite de contacts de votre offre : non gardée', 'au-delà de la limite de contacts de votre offre : non gardées'], ['over your plan’s contact limit: not kept', 'over your plan’s contact limit: not kept'])}
                </li>
              )}
              {apercu.sansFiche > 0 && (
                <li className="text-ink-500">
                  {fichesACreer === undefined
                    ? nombre(apercu.sansFiche, ['sans fiche à son numéro : comptée, jamais gardée', 'sans fiche à leur numéro : comptées, jamais gardées'], ['without a record for its phone: counted, never kept', 'without a record for their phone: counted, never kept'])
                    : nombre(
                      apercu.sansFiche,
                      ['sans fiche créée (un contact supprimé après la commande, un STOP, un numéro absent de WhatsApp, ou un numéro sur la seule livraison, comme un cadeau) : comptée, jamais gardée', 'sans fiche créée (un contact supprimé après la commande, un STOP, un numéro absent de WhatsApp, ou un numéro sur la seule livraison, comme un cadeau) : comptées, jamais gardées'],
                      ['without a record created (a contact deleted after the order, a STOP, a number not on WhatsApp, or a number only on the shipping address, like a gift): counted, never kept', 'without a record created (a contact deleted after the order, a STOP, a number not on WhatsApp, or a number only on the shipping address, like a gift): counted, never kept'],
                    )}
                </li>
              )}
              {apercu.sansNumero > 0 && (
                <li className="text-ink-500">
                  {nombre(apercu.sansNumero, ['sans numéro WhatsApp utilisable : comptée, jamais gardée', 'sans numéro WhatsApp utilisable : comptées, jamais gardées'], ['without a usable WhatsApp number: counted, never kept', 'without a usable WhatsApp number: counted, never kept'])}
                </li>
              )}
              {apercu.ecartees > 0 && (
                <li className="text-ink-500">
                  {nombre(apercu.ecartees, ['écartée : jamais payée ou illisible', 'écartées : jamais payées ou illisibles'], ['left out: never paid or unreadable', 'left out: never paid or unreadable'])}
                </li>
              )}
            </ul>
            {!apercu.complet && (
              <p className="text-ink-500" data-testid={id('-partiel')}>
                {t('La boutique a beaucoup de commandes : l’aperçu n’a pas tout lu. Le rattrapage, lui, lira tout.', 'The store has many orders: the preview did not read them all. The catch-up will read everything.')}
              </p>
            )}
            {rienALire && (
              <p className="text-ink-900">
                {t(`Aucune commande payée depuis le ${formatDate(apercu.fenetreDebut, locale)}.`, `No paid order since ${formatDate(apercu.fenetreDebut, locale)}.`)}
              </p>
            )}
            {apercu.fenetre?.limite === 'free' && (
              <p className="text-ink-500" data-testid={id('-fenetre')}>
                {plateforme === 'woocommerce'
                  ? t('Avec l’offre Pro, le rattrapage remonte jusqu’à 24 mois.', 'With the Pro plan, the catch-up goes back up to 24 months.')
                  : t(
                    'Avec l’offre Pro, et le droit read_all_orders sur l’app de la boutique, le rattrapage remonte jusqu’à 24 mois.',
                    'With the Pro plan, and the read_all_orders scope on the store app, the catch-up goes back up to 24 months.',
                  )}
              </p>
            )}
            {apercu.fenetre?.limite === 'sans_droit' && (
              <p className="text-ink-500" data-testid={id('-fenetre')}>
                {t(
                  'Pour remonter jusqu’à 24 mois, ajoutez le droit read_all_orders à l’app Messaging Me de la boutique, publiez sa nouvelle version, puis réinstallez-la.',
                  'To go back up to 24 months, add the read_all_orders scope to the Messaging Me app of the store, release its new version, then reinstall it.',
                )}
              </p>
            )}
            <p className="text-ink-500" data-testid={id('-regle')}>
              {fichesACreer === undefined
                ? t(
                  'Aucune fiche n’est créée et aucun message ne part. Le rattrapage tourne en arrière-plan : quelques minutes pour la plupart des boutiques, plus d’une heure pour les très grandes.',
                  'No record is created and no message goes out. The catch-up runs in the background: a few minutes for most stores, over an hour for the largest.',
                )
                : plateforme === 'woocommerce'
                  // Le ménage du premier 131026 ne vise que les fiches nées de Shopify (`todo.md`, WooCommerce lot 2) :
                  // la phrase qui le promet n'est pas dite pour WooCommerce.
                  ? t(
                    'Aucun message ne part. Le rattrapage tourne en arrière-plan : quelques minutes pour la plupart des boutiques, plus d’une heure pour les très grandes.',
                    'No message goes out. The catch-up runs in the background: a few minutes for most stores, over an hour for the largest.',
                  )
                  : t(
                    'Aucun message ne part. Une fiche créée par le rattrapage est supprimée si WhatsApp ne trouve pas son numéro au premier envoi, et sa place revient. Le rattrapage tourne en arrière-plan : quelques minutes pour la plupart des boutiques, plus d’une heure pour les très grandes.',
                    'No message goes out. A record the catch-up creates is deleted if WhatsApp does not find its number at the first message, and its place comes back. The catch-up runs in the background: a few minutes for most stores, over an hour for the largest.',
                  )}
            </p>
          </>
        )}
        {erreur && <p className="text-danger" data-testid={id('-erreur')}>{erreur}</p>}
      </div>
    </Modale>
  );
}
