'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { RangeBar } from '@/components/RangeBar';
import { IntroPage, TitrePage } from '@/components/TitrePage';
import type { Session } from '@/lib/session';
import { getJoignabilite, getRoi, getVentes, type StatsRange } from '@/lib/api';
import { ApiError, erreurDeChargement } from '@/lib/http';
import { useT, useLocale } from '@/lib/i18n';
import { presetRange } from '@/lib/range';
import { fmtNum } from '@/lib/format';
import type { Locale } from '@/lib/locale';
import { fmtMontant, libelleSource, lireVentes, type ChiffreVentesVue } from '@/lib/ventes';
import { fmtRoi, lireRoi, type RoiVue } from '@/lib/roi';
import { lireJoignabilite, partDesExpediees, tauxJoignabilite, type JoignabiliteVue } from '@/lib/joignabilite-shopify';
import { CourbeRoi } from '@/components/analytics/CourbeRoi';
import { chargerSegments } from '@/lib/segments';

/**
 * Analytics > Quantitatif > **Shopify** : ce que les envois WhatsApp ont rapporté sur la boutique (plan
 * `docs/superpowers/plans/2026-10-30-revenus-attribues-lot-2.md`, tâche 5). La lecture est celle de l'outil MCP
 * `get_revenue_stats` et de la page Shopify (`src/shopify/chiffre.ts`) : trois surfaces, un seul chiffre.
 *
 * 🔴 PAR DEVISE, JAMAIS ADDITIONNÉES, et LES COMMANDES DE TEST À PART : une boutique de développement n'a que celles-là,
 * l'écran les annonce sans les compter. La règle se lit sous le chiffre, pas dans une infobulle : une concordance dans
 * le temps n'est pas une preuve, et l'écran le dit.
 *
 * ⚠️ LA CONSOLE PART SUR VERCEL AVANT L'API : tant que `/stats/ventes` n'est pas déployée, elle rend 404, et l'écran dit
 * « pas encore disponible ».
 *
 * LE ROI DES MESSAGES (plan `docs/superpowers/plans/2026-11-06-roi-shopify.md`, tâche 6) : une carte au-dessus du chiffre,
 * ce que les leviers de vente ont coûté en face de ce qu'ils ont ramené, et le tableau « Par source » qui part de tout ce
 * qui a coûté. Lu sur sa propre route (`/stats/roi`) : si elle manque (404, console publiée avant l'API) ou ne se lit
 * pas, la page reste celle d'avant, sans la carte, plutôt que d'afficher un coût faux.
 *
 * LA JOIGNABILITÉ WHATSAPP (segments Shopify enrichis, lot 2b) : une carte en bas de la page, les commandes expédiées de
 * la période et ce que leurs messages sont devenus. Même règle que le ROI : sa propre route (`/stats/joignabilite`), et
 * sans elle (404, réponse illisible) la page reste celle d'avant, sans la carte.
 */
export default function ShopifyQuantiPage() {
  return <AppShell active="quanti-shopify">{(session) => <ShopifyInner session={session} />}</AppShell>;
}

type Etat =
  | { etat: 'chargement' }
  | { etat: 'pret'; ventes: ChiffreVentesVue }
  | { etat: 'indisponible' }
  | { etat: 'illisible' }
  | { etat: 'erreur'; message: string };

function ShopifyInner({ session }: { session: Session }) {
  const t = useT();
  const { locale } = useLocale();
  // La même période par défaut que les sous-onglets voisins : passer de l'un à l'autre ne change pas la fenêtre.
  const [range, setRange] = useState<StatsRange>(() => presetRange(30));
  const [etat, setEtat] = useState<Etat>({ etat: 'chargement' });
  const [roi, setRoi] = useState<RoiVue | null>(null);
  const [joignabilite, setJoignabilite] = useState<JoignabiliteVue | null>(null);
  // La boutique de l'espace peut être WooCommerce (lot 3) : la page la nomme, sans parler de paniers qu'elle n'a pas.
  const [woo, setWoo] = useState(false);
  useEffect(() => {
    let alive = true;
    chargerSegments(session.tenantId).then((s) => { if (alive) setWoo(s?.boutique?.plateforme === 'woocommerce'); }).catch(() => {});
    return () => { alive = false; };
  }, [session.tenantId]);

  useEffect(() => {
    // Une réponse arrivée après un changement de période ne doit pas écraser celle de la période affichée.
    let actif = true;
    setEtat({ etat: 'chargement' });
    getVentes(session.tenantId, range)
      .then((brut) => {
        if (!actif) return;
        const ventes = lireVentes(brut);
        setEtat(ventes ? { etat: 'pret', ventes } : { etat: 'illisible' });
      })
      .catch((err: unknown) => {
        if (!actif) return;
        setEtat(err instanceof ApiError && err.status === 404 ? { etat: 'indisponible' } : { etat: 'erreur', message: erreurDeChargement(err, t) });
      });
    return () => { actif = false; };
  }, [session.tenantId, range, t]);

  useEffect(() => {
    let actif = true;
    setRoi(null);
    // Toute panne laisse la page sans la carte : le chiffre voisin reste juste, et un coût absent ne se lit pas « 0 ».
    getRoi(session.tenantId, range).then((brut) => { if (actif) setRoi(lireRoi(brut)); }).catch(() => { if (actif) setRoi(null); });
    return () => { actif = false; };
  }, [session.tenantId, range]);

  useEffect(() => {
    let actif = true;
    setJoignabilite(null);
    // Comme le ROI : toute panne laisse la page sans la carte, jamais un zéro qui se lirait « personne n'est sur WhatsApp ».
    getJoignabilite(session.tenantId, range)
      .then((brut) => { if (actif) setJoignabilite(lireJoignabilite(brut)); })
      .catch(() => { if (actif) setJoignabilite(null); });
    return () => { actif = false; };
  }, [session.tenantId, range]);

  return (
    <div className="space-y-4">
      {/* La barre reste un enfant DIRECT de la page : elle est collante, et un conteneur à sa mesure la bornerait. */}
      <RangeBar title={<TitrePage>{woo ? 'WooCommerce' : t('Shopify', 'Shopify')}</TitrePage>} range={range} onChange={setRange} />
      <IntroPage>
        {woo
          ? t(
            'Ce que vos envois WhatsApp ont rapporté sur votre boutique WooCommerce : les commandes payées après un message, et la part prouvée.',
            'What your WhatsApp sends brought in on your WooCommerce store: orders paid after a message, and the proven part.',
          )
          : t(
            'Ce que vos envois WhatsApp ont rapporté sur votre boutique Shopify : les commandes payées après un message, la part prouvée, et vos paniers relancés.',
            'What your WhatsApp sends brought in on your Shopify store: orders paid after a message, the proven part, and your reminded checkouts.',
          )}
      </IntroPage>
      {etat.etat === 'chargement' && <p className="text-sm text-ink-500">{t('Chargement des statistiques…', 'Loading statistics…')}</p>}
      {etat.etat === 'indisponible' && (
        <p data-testid="ventes-indisponible" className="rounded-controle bg-ink-50 px-3 py-2 text-sm text-ink-500">
          {t('Ces indicateurs ne sont pas encore disponibles.', 'These metrics are not available yet.')}
        </p>
      )}
      {etat.etat === 'illisible' && (
        <p data-testid="ventes-illisible" className="rounded-controle bg-ink-50 px-3 py-2 text-sm text-ink-500">
          {t('Ces indicateurs ne sont pas lisibles pour le moment. Réessayez dans quelques minutes.', 'These metrics cannot be read right now. Try again in a few minutes.')}
        </p>
      )}
      {etat.etat === 'erreur' && <p className="rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{etat.message}</p>}
      {etat.etat === 'pret' && <Tableau ventes={etat.ventes} roi={roi} locale={locale} t={t} />}
      {joignabilite && <CarteJoignabilite v={joignabilite} locale={locale} t={t} />}
    </div>
  );
}

type T = (fr: string, en?: string) => string;

function Tableau({ ventes, roi, locale, t }: { ventes: ChiffreVentesVue; roi: RoiVue | null; locale: Locale; t: T }) {
  const { reel, test, paniers } = ventes;
  const montant = (m: string, devise: string) => fmtMontant(m, devise, locale);
  const commandesTest = test.totaux.reduce((n, x) => n + x.commandes, 0);
  const brutsTest = test.totaux.map((x) => montant(x.brut, x.devise)).join(' · ');
  // Les seules parts prouvées non nulles, par devise : « dont 0 prouvés » ne dirait rien.
  const prouvesTest = test.totaux.filter((x) => Number(x.prouve) > 0).map((x) => montant(x.prouve, x.devise)).join(' · ');
  return (
    <>
      {roi && <CarteRoi roi={roi} locale={locale} t={t} />}
      {reel.totaux.length === 0 ? (
        <p data-testid="ventes-vide" className="rounded-controle bg-ink-50 px-3 py-2 text-sm text-ink-500">
          {t('Aucune commande attribuée sur la période.', 'No order attributed in the period.')}
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {reel.totaux.map((x) => (
            <div key={x.devise} data-testid={`ventes-total-${x.devise}`} className="rounded-carte border border-ink-200 bg-white p-5">
              <div className="text-xs font-medium text-ink-500">{t('Chiffre d’affaires brut', 'Gross revenue')} ({x.devise})</div>
              <div className="mt-1.5 text-3xl font-semibold tracking-tight tabular-nums text-ink-900">{montant(x.brut, x.devise)}</div>
              <div className="mt-1 text-xs text-ink-500">
                {t(`dont ${montant(x.prouve, x.devise)} prouvés · ${fmtNum(x.commandes, locale)} commandes`,
                  `of which ${montant(x.prouve, x.devise)} proven · ${fmtNum(x.commandes, locale)} orders`)}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Comment on compte : dit SOUS le chiffre, pas dans une infobulle. */}
      <p data-testid="ventes-regle" className="text-xs text-ink-500">
        {t(
          'Commandes payées dans les 5 jours après un message WhatsApp reçu, attribuées au dernier envoi. Prouvé : panier relancé payé, ou visite venue de vos liens WhatsApp. Le reste est une concordance dans le temps, pas une preuve. Remboursements non déduits.',
          'Orders paid within 5 days after a WhatsApp message was received, credited to the last send. Proven: a reminded checkout paid, or a visit that came through your WhatsApp links. The rest is a match in time, not a proof. Refunds not deducted.',
        )}
      </p>

      {roi && roi.devise && (roi.sources.length > 0 || roi.autres) ? (
        <SourcesRoi roi={roi} devise={roi.devise} ventes={ventes} locale={locale} t={t} />
      ) : reel.sources.length > 0 && (
        <div className="rounded-carte border border-ink-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-ink-900">{t('Par source', 'By source')}</h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] text-left text-xs" data-testid="ventes-sources">
              <thead>
                <tr className="text-ink-500">
                  <th className="py-1 pr-2 font-medium">{t('Source', 'Source')}</th>
                  <th className="py-1 pr-2 text-right font-medium">{t('Brut', 'Gross')}</th>
                  <th className="py-1 pr-2 text-right font-medium">{t('Dont prouvé', 'Proven')}</th>
                  <th className="py-1 text-right font-medium">{t('Commandes', 'Orders')}</th>
                </tr>
              </thead>
              <tbody>
                {reel.sources.map((s, i) => (
                  <tr key={`${s.source}-${s.campaignId ?? i}-${s.devise}`} className="border-t border-ink-100">
                    <td className="py-1 pr-2 text-ink-900">{libelleSource(s, t)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums text-ink-900">{montant(s.brut, s.devise)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums text-ink-900">{montant(s.prouve, s.devise)}</td>
                    <td className="py-1 text-right tabular-nums text-ink-900">{fmtNum(s.commandes, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="rounded-carte border border-ink-200 bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-ink-900">{t('Paniers abandonnés', 'Abandoned checkouts')}</h3>
        <dl className="grid gap-3 text-sm sm:grid-cols-3" data-testid="ventes-paniers">
          <Compteur testid="ventes-relances" libelle={t('Relancés', 'Reminded')} valeur={fmtNum(paniers.relances, locale)} />
          <Compteur testid="ventes-recuperes" libelle={t('Récupérés', 'Recovered')} valeur={fmtNum(paniers.recuperes, locale)} />
          <Compteur
            testid="ventes-montant-recupere"
            libelle={t('Montant récupéré', 'Amount recovered')}
            valeur={paniers.montants.length === 0 ? fmtNum(0, locale) : paniers.montants.map((m) => montant(m.montant, m.devise)).join(' · ')}
          />
        </dl>
        <p className="mt-3 text-xs text-ink-500">
          {t(
            'Selon la date de la relance : un panier relancé la veille de la période et payé dedans compte dans le chiffre, pas dans les récupérés.',
            'By reminder date: a checkout reminded the day before the period and paid within it counts in the revenue, not in the recovered.',
          )}
        </p>
      </div>

      {(commandesTest > 0 || paniers.recuperesTest > 0) && (
        <p data-testid="ventes-tests" className="text-xs text-ink-500">
          {/* Une boutique de développement n'a QUE des commandes de test : leur part prouvée et leurs paniers récupérés se
              lisent ici, chaque morceau seulement s'il existe (relecture du lot B). */}
          {[
            commandesTest > 0 && t(
              `${fmtNum(commandesTest, locale)} commandes de test, non comptées : ${brutsTest}${prouvesTest ? ` (dont ${prouvesTest} prouvés)` : ''}`,
              `${fmtNum(commandesTest, locale)} test orders, not counted: ${brutsTest}${prouvesTest ? ` (of which ${prouvesTest} proven)` : ''}`,
            ),
            paniers.recuperesTest > 0 && t(
              paniers.recuperesTest === 1 ? '1 panier relancé récupéré en test' : `${fmtNum(paniers.recuperesTest, locale)} paniers relancés récupérés en test`,
              paniers.recuperesTest === 1 ? '1 reminded checkout recovered in test' : `${fmtNum(paniers.recuperesTest, locale)} reminded checkouts recovered in test`,
            ),
          ].filter(Boolean).join(' ; ')}.
        </p>
      )}
    </>
  );
}

/**
 * La carte « Joignabilité WhatsApp » (spec des segments Shopify enrichis, « L'écran, en mots ») : les deux nombres côte à
 * côte, le taux en phrase, puis les quatre parts qui ne sont pas livrées, dans l'ordre de la spec. 🔴 Sans expédition sur
 * la période, aucun pourcentage : « 0 % » se lirait « personne n'est sur WhatsApp ».
 */
function CarteJoignabilite({ v, locale, t }: { v: JoignabiliteVue; locale: Locale; t: T }) {
  const taux = tauxJoignabilite(v);
  const part = (n: number) => partDesExpediees(n, v);
  const ligne = (testid: string, n: number, fr: string, en: string) => (
    <li data-testid={testid} className="flex justify-between gap-3">
      <span>{fmtNum(n, locale)} {t(fr, en)}</span>
      <span className="tabular-nums text-ink-500">{part(n)} %</span>
    </li>
  );
  return (
    <div className="rounded-carte border border-ink-200 bg-white p-5" data-testid="joignabilite-carte">
      <h3 className="mb-3 text-sm font-semibold text-ink-900">{t('Joignabilité WhatsApp', 'WhatsApp reachability')}</h3>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-ink-500">{t('Commandes expédiées', 'Shipped orders')}</dt>
          <dd data-testid="joignabilite-expediees" className="text-3xl font-semibold tracking-tight tabular-nums text-ink-900">{fmtNum(v.expediees, locale)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-500">{t('Messages livrés', 'Messages delivered')}</dt>
          <dd data-testid="joignabilite-messages" className="text-3xl font-semibold tracking-tight tabular-nums text-ink-900">{fmtNum(v.messagesLivres, locale)}</dd>
        </div>
      </dl>
      {taux === null ? (
        <p data-testid="joignabilite-vide" className="mt-3 text-sm text-ink-500">
          {t('Aucune commande expédiée sur la période : rien à rapporter.', 'No order shipped in the period: nothing to report.')}
        </p>
      ) : (
        <>
          <p data-testid="joignabilite-taux" className="mt-3 text-sm text-ink-900">
            {t(
              `${taux} % des commandes expédiées ont reçu au moins un WhatsApp livré. Livré veut dire accusé reçu par le téléphone, pas seulement accepté par Meta.`,
              `${taux} % of shipped orders received at least one delivered WhatsApp. Delivered means acknowledged by the phone, not just accepted by Meta.`,
            )}
          </p>
          <ul className="mt-3 space-y-1 text-sm text-ink-700" data-testid="joignabilite-parts">
            {ligne('joignabilite-sans-numero', v.sansNumero, 'sans numéro', 'without a number')}
            {ligne('joignabilite-invalides', v.invalides, 'numéro invalide ou fixe', 'invalid or landline number')}
            {ligne('joignabilite-supprimees', v.supprimees, 'échec, contact supprimé', 'failed, contact deleted')}
            {ligne('joignabilite-attente', v.enAttente, 'en attente d’accusé', 'awaiting acknowledgement')}
            {/* La sixième part (lot 3) : absente d'une API plus ancienne, qui comptait ces commandes en attente. */}
            {v.pasLivrable !== undefined && ligne(
              'joignabilite-pas-livrable', v.pasLivrable,
              'pas de message livrable (automation éteinte, STOP ou échec)', 'no deliverable message (automation off, STOP or failure)',
            )}
          </ul>
          <p data-testid="joignabilite-deux-messages" className="mt-3 text-xs text-ink-500">
            {t(
              'Une commande peut recevoir deux messages, la confirmation et l’avis d’expédition : les messages livrés peuvent dépasser les commandes livrées.',
              'An order can receive two messages, the confirmation and the shipping notice: delivered messages can exceed delivered orders.',
            )}
          </p>
        </>
      )}
      {v.testExpediees > 0 && (
        <p data-testid="joignabilite-tests" className="mt-2 text-xs text-ink-400">
          {t(
            v.testExpediees === 1 ? '1 commande de test expédiée, hors du taux.' : `${fmtNum(v.testExpediees, locale)} commandes de test expédiées, hors du taux.`,
            v.testExpediees === 1 ? '1 test order shipped, not in the rate.' : `${fmtNum(v.testExpediees, locale)} test orders shipped, not in the rate.`,
          )}
        </p>
      )}
    </div>
  );
}

function Compteur({ testid, libelle, valeur }: { testid: string; libelle: string; valeur: string }) {
  return (
    <div>
      <dt className="text-xs text-ink-500">{libelle}</dt>
      <dd data-testid={testid} className="text-xl font-semibold tabular-nums text-ink-900">{valeur}</dd>
    </div>
  );
}

/**
 * La carte du ROI : dépensé, ramené, ROI, puis les deux courbes cumulées et ce qu'il faut savoir pour lire le coût
 * (estimé, partiel, une autre devise à part). Le ROI ne se calcule que dans la devise de la boutique.
 */
function CarteRoi({ roi, locale, t }: { roi: RoiVue; locale: Locale; t: T }) {
  if (!roi.devise) {
    return (
      <p data-testid="roi-devise-inconnue" className="rounded-controle bg-ink-50 px-3 py-2 text-sm text-ink-500">
        {t('La devise de vos coûts de messages est inconnue : le ROI ne peut pas être calculé.', 'The currency of your message costs is unknown: the ROI cannot be computed.')}
      </p>
    );
  }
  const devise = roi.devise;
  const montant = (m: number | string) => fmtMontant(String(m), devise, locale);
  const autres = roi.autresDevises
    .map((a) => (a.devise ? fmtMontant(String(a.cout), a.devise, locale) : `${a.cout} (${t('devise inconnue', 'unknown currency')})`))
    .join(t(' et ', ' and '));
  return (
    <div className="rounded-carte border border-ink-200 bg-white p-5" data-testid="roi-carte">
      <h3 className="mb-3 text-sm font-semibold text-ink-900">{t('Ce que vos messages ont coûté, et rapporté', 'What your messages cost, and brought in')}</h3>
      <dl className="mb-4 grid gap-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-ink-500">{t('Dépensé', 'Spent')}</dt>
          <dd data-testid="roi-depense" className="text-xl font-semibold tabular-nums text-ink-900">{montant(roi.depense)}</dd>
          {roi.ia > 0 && <dd className="text-xs text-ink-500">{t(`dont ${montant(roi.ia)} d’agent IA`, `of which ${montant(roi.ia)} of AI agent`)}</dd>}
        </div>
        <div>
          <dt className="text-xs text-ink-500">{t('Ramené (brut)', 'Brought in (gross)')}</dt>
          <dd data-testid="roi-ramene" className="text-xl font-semibold tabular-nums text-ink-900">{montant(roi.ramene)}</dd>
          <dd className="text-xs text-ink-500">{t(`dont ${montant(roi.prouve)} prouvés`, `of which ${montant(roi.prouve)} proven`)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-500">{t('ROI', 'ROI')}</dt>
          <dd data-testid="roi-pct" className="text-xl font-semibold tabular-nums text-ink-900">
            {roi.roiPct === null ? t('aucun coût sur la période', 'no cost in the period') : fmtRoi(roi.roiPct, locale)}
          </dd>
        </div>
      </dl>
      <CourbeRoi serie={roi.serie} devise={devise} />
      <div className="mt-3 space-y-1 text-xs text-ink-500" data-testid="roi-notes">
        <p>
          {t(
            'Le coût compte les campagnes, relances de panier, scénarios et agents, pas les confirmations de commande. Une vente est datée de son paiement, un coût de son envoi : une vente du début de période peut venir d’un message envoyé jusqu’à 5 jours avant. ROI = (ramené - dépensé) / dépensé.',
            'The cost counts campaigns, checkout reminders, scenarios and agents, not order confirmations. A sale is dated by its payment, a cost by its send: a sale early in the period can come from a message sent up to 5 days before. ROI = (brought in - spent) / spent.',
          )}
        </p>
        {roi.estime && (
          <p data-testid="roi-estime">
            {t('Coût estimé à partir des tarifs de Meta et de notre grille, sauf les messages de la ligne de crédit, comptés à leur coût réel.',
              'Cost estimated from Meta’s rates and our price grid, except credit line messages, counted at their real cost.')}
          </p>
        )}
        {roi.partiel && (
          <p data-testid="roi-partiel">
            {t('Certains envois n’ont pas de prix connu (e-mail, catégorie ou tarif inconnu) : le coût affiché est un minimum.',
              'Some sends have no known price (email, unknown category or rate): the cost shown is a minimum.')}
          </p>
        )}
        {roi.autresDevises.length > 0 && (
          <p data-testid="roi-autres-devises">
            {t(`Hors ${autres} de coûts dans une autre devise que celle de la boutique, non comptés dans le ROI.`,
              `Excluding ${autres} of costs in another currency than the store’s, not counted in the ROI.`)}
          </p>
        )}
      </div>
    </div>
  );
}

/** « Par source » quand le ROI est là : chaque source qui a coûté ou vendu, triée par coût, avec son ROI. */
function SourcesRoi({ roi, devise, ventes, locale, t }: { roi: RoiVue; devise: string; ventes: ChiffreVentesVue; locale: Locale; t: T }) {
  const montant = (m: number | string) => fmtMontant(String(m), devise, locale);
  const cle = (source: string, campaignId: string | null) => `${source}|${campaignId ?? ''}`;
  const detail = new Map(ventes.reel.sources.filter((v) => v.devise === devise).map((v) => [cle(v.source, v.campaignId), v]));
  const nd = <span className="text-ink-400">{t('n/d', 'n/a')}</span>;
  return (
    <div className="rounded-carte border border-ink-200 bg-white p-5">
      <h3 className="mb-3 text-sm font-semibold text-ink-900">{t('Par source', 'By source')}</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-left text-xs" data-testid="roi-sources">
          <thead>
            <tr className="text-ink-500">
              <th className="py-1 pr-2 font-medium">{t('Source', 'Source')}</th>
              <th className="py-1 pr-2 text-right font-medium">{t('Coût', 'Cost')}</th>
              <th className="py-1 pr-2 text-right font-medium">{t('Brut', 'Gross')}</th>
              <th className="py-1 pr-2 text-right font-medium">{t('Dont prouvé', 'Proven')}</th>
              <th className="py-1 pr-2 text-right font-medium">{t('Commandes', 'Orders')}</th>
              <th className="py-1 text-right font-medium">{t('ROI', 'ROI')}</th>
            </tr>
          </thead>
          <tbody>
            {roi.sources.map((s, i) => {
              const v = detail.get(cle(s.source, s.campaignId));
              return (
                <tr key={`${s.source}-${s.campaignId ?? i}`} className="border-t border-ink-100">
                  <td className="py-1 pr-2 text-ink-900">{libelleSource(s, t)}</td>
                  <td className="py-1 pr-2 text-right tabular-nums text-ink-900">
                    {s.cout === null ? nd : montant(s.cout)}
                    {s.partiel && <span className="text-ink-500">{t(' (minimum)', ' (minimum)')}</span>}
                  </td>
                  <td className="py-1 pr-2 text-right tabular-nums text-ink-900">{montant(s.brut)}</td>
                  <td className="py-1 pr-2 text-right tabular-nums text-ink-900">{montant(v?.prouve ?? '0')}</td>
                  <td className="py-1 pr-2 text-right tabular-nums text-ink-900">{fmtNum(v?.commandes ?? 0, locale)}</td>
                  <td className="py-1 text-right tabular-nums text-ink-900">{s.roiPct === null ? nd : fmtRoi(s.roiPct, locale)}</td>
                </tr>
              );
            })}
            {roi.autres && (
              <tr className="border-t border-ink-100" data-testid="roi-sources-autres">
                <td className="py-1 pr-2 text-ink-500">{t(`${fmtNum(roi.autres.sources, locale)} autres sources`, `${fmtNum(roi.autres.sources, locale)} other sources`)}</td>
                <td className="py-1 pr-2 text-right tabular-nums text-ink-900">{montant(roi.autres.cout)}</td>
                <td colSpan={4} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
