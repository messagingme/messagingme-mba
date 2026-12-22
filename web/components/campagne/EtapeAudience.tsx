'use client';

import { useState } from 'react';
import { CsvImport } from '@/components/CsvImport';
import { HubspotListImport } from '@/components/HubspotListImport';
import { fmtNum } from '@/lib/format';
import {
  audienceParListe, auFilDeLEau, filtresDesImportes,
  type AudienceChoix, type SourceAudience,
} from '@/lib/audience';
import { formatDate } from '@/lib/day';
import { useSegments } from '@/lib/use-segments';
import { nbRetenus, selectionTout } from '@/lib/selection-contacts';
import { ListeDestinataires, useContactsFiltres, type RestaurationSelection } from '@/components/campagne/ListeDestinataires';
import { SourceWebhook } from '@/components/campagne/SourceWebhook';
import type { CapacitesEspace, EtatCampagne, ReferencesContenu } from '@/components/campagne/AssistantCampagne';
import { TitrePage } from '@/components/TitrePage';
import { LogoHubSpot, LogoShopify } from '@/components/LogosCanaux';
import { useT, useLocale } from '@/lib/i18n';
import { Icone } from '@/components/Icone';

/**
 * ÉTAPE 4 : QUI reçoit.
 *
 * 🔴 ELLE ARRIVE APRÈS LE CONTENU, ET C'EST UN CHOIX ASSUMÉ (décision d'ordre du 2026-09-12). On
 * compose d'abord ce qu'on veut dire, on choisit ensuite à qui : c'est l'ordre naturel d'une campagne,
 * et c'est celui qui évite de figer une audience avant de savoir ce qu'on lui envoie. Le prix de cet
 * ordre est que l'opérateur a réglé son repli sans savoir combien de monde il concerne, et c'est le
 * RÉCAPITULATIF qui le rachète : il montre la répartition, pas un résumé.
 *
 * 🔴 ELLE SAIT CE QUE L'ANCIEN FORMULAIRE SAVAIT, ET PAR LES MÊMES BRIQUES (2026-09-13). Elle a été
 * livrée réduite à deux boutons radio, et le plan rangeait la sélection fine en « capacité manquante » à
 * traiter plus tard : vu de l'utilisateur, ce n'est pas une capacité absente, c'est une RÉGRESSION. Les
 * filtres du mini-CRM, les exclusions, l'import de fichier, les listes HubSpot et les cases à cocher
 * reviennent donc, en RÉUTILISANT les composants de l'écran en service (`ContactFilterPanel`,
 * `CsvImport`, `HubspotListImport`, `ListeDestinataires`). Toute ligne réécrite ici aurait donné une
 * seconde définition de l'audience, à tenir d'accord avec la première à la main.
 *
 * 🔴 LE COMPTE VIENT DU SERVEUR, PAS D'UNE LISTE RAPATRIÉE. `countContacts` rend un nombre ; charger les
 * contacts pour les compter dans le navigateur est exactement ce que l'audit du 2026-09-02 a fermé
 * (« tout sélectionner » rapatriait jusqu'à 100 000 identifiants, et la création échouait vers 25 000
 * sur le plafond de 1 Mo du corps de requête).
 *
 * ⚠️ UNE SEULE COLONNE, BLOCS EMPILÉS. Même règle que les étapes 2 et 3 : sur un 13 pouces la console
 * laisse environ 990 px utiles, et une grille qui se réorganise sous un seuil produit précisément les
 * chevauchements que ce lot existe pour empêcher.
 *
 * ⚠️ LA CASE « ÉCARTER LES INJOIGNABLES » A DISPARU AU PROFIT DU PANNEAU DE FILTRES, qui porte la MÊME
 * question (« Joignabilité WhatsApp : sauf les injoignables connus », clé `joignabiliteWhatsApp`).
 * Garder les deux aurait donné deux commandes pour un seul filtre, c'est-à-dire la divergence en
 * miniature : cocher l'une sans l'autre, et l'écran ne sait plus dire ce qui est posé.
 *
 * 🔴 L'ONGLET « SHOPIFY » N'EST PAS UN IMPORT (spec du 2026-11-21, lot 1) : c'est la même liste, le même
 * `ContactFilterPanel` et le même compte que « Liste de contacts », volet Shopify ouvert. Les filtres restent d'un
 * onglet à l'autre (`choisirSource` ne touche qu'à la sélection) : deux onglets qui garderaient chacun leurs filtres
 * afficheraient deux nombres pour la même campagne.
 */
export function EtapeAudience({
  tenantId,
  etat,
  references,
  capacites,
  restauration,
  onAudience,
}: {
  tenantId: string;
  etat: EtatCampagne;
  references: ReferencesContenu;
  capacites: CapacitesEspace;
  /**
   * La sélection d'un brouillon repris, à appliquer au PREMIER chargement et à lui seul.
   *
   * 🔴 SANS ELLE, REPRENDRE UN BROUILLON PERD SES DESTINATAIRES : le chargement de la liste recoche tout
   * par défaut, et il tombe juste après la restauration. Cf. le docblock de `AssistantCampagne`.
   */
  restauration?: React.MutableRefObject<RestaurationSelection | null>;
  /**
   * MODIFIER L'AUDIENCE, SUR L'ÉTAT COURANT.
   *
   * 🔴 ELLE VIENT DE LA COQUILLE, ET C'EST CE QUI LA REND SÛRE. Fabriquée ici, elle relirait
   * `etat.audience` du RENDU : une écriture asynchrone (le panneau du fil de l'eau efface une adresse
   * morte quand la liste revient du réseau) repartirait alors d'une audience périmée et remettrait les
   * filtres et les coches d'avant. C'est le même invariant que `onContenu` à l'étape précédente.
   */
  onAudience: (patch: Partial<AudienceChoix>) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const audience = etat.audience;
  const modifier = onAudience;
  /** Un import en vol GÈLE les boutons de source : changer de source démonterait l'import et sa requête. */
  const [importEnCours, setImportEnCours] = useState(false);
  /**
   * Combien de contacts de la sélection reprise ont DISPARU (supprimés, ou sortis des filtres depuis).
   *
   * ⚠️ SE TAIRE FERAIT REVENIR L'OPÉRATEUR SUR UNE CAMPAGNE QUI VISE MOINS DE MONDE qu'il ne l'a laissée,
   * sans que rien ne l'explique : il ne s'en apercevrait pas, ce qui est pire que de tout recocher.
   */
  const [selectionReduite, setSelectionReduite] = useState<number | null>(null);

  const page = useContactsFiltres({
    tenantId,
    filtres: audience.filtres,
    actif: audienceParListe(audience),
    selection: audience.selection,
    onSelection: (selection) => modifier({ selection }),
    ...(restauration ? { restauration } : {}),
    onReduite: setSelectionReduite,
  });

  /**
   * APRÈS UN IMPORT, LES CONTACTS SONT DANS LE CRM ET TAGGÉS : on pivote sur la source CRM, filtrée par
   * leur(s) tag(s), et on vise « tout ce qui correspond ».
   *
   * ⚠️ `selectionTout()` PLUTÔT QUE LES LIGNES AFFICHÉES, et c'est là que cet écran s'écarte
   * volontairement de l'ancien formulaire : la liste ne montre qu'UNE PAGE (20 lignes par défaut), or un
   * fichier de 2 000 contacts vient d'être importé. Cocher la page ferait partir la campagne à 20 personnes,
   * en affichant « 20 » comme si c'était tout. Le filtre de tag, lui, les désigne tous.
   */
  const apresImport = (tags: string[]): void => {
    modifier({ source: 'crm', filtres: filtresDesImportes(tags), selection: selectionTout() });
  };

  /**
   * 🔴 CHANGER DE SOURCE OUBLIE CE QUI ÉTAIT VISÉ. Sans ça : on clique « Tout sélectionner » sur le CRM
   * (filtres vides = tout l'espace), on bascule sur « Import fichier », et l'écran montre un widget
   * d'upload vide pendant que l'état retient encore la cible du CRM. Plus rien à l'écran ne dit ce qui
   * est visé, et lancer enverrait à tout l'espace.
   */
  const choisirSource = (source: SourceAudience): void => {
    modifier({ source, selection: selectionTout() });
    /**
     * 🔴 ET LA REPRISE D'UN BROUILLON EST OUBLIÉE AVEC, pour la même raison que la ligne au-dessus. Le
     * chargement de la liste ne tourne que sur la source CRM : une marque laissée ARMÉE y survivrait à un
     * détour par « Import fichier », et le premier retour au CRM appliquerait une sélection qui
     * appartenait à une AUTRE source, en pratique vide. Rien ne serait coché là où tout devrait l'être.
     */
    if (restauration) restauration.current = null;
    setSelectionReduite(null);
  };

  const retenus = nbRetenus(audience.selection, page.total);
  const hubspotVisible = capacites.hubspotListes;
  /**
   * LA BOUTIQUE QUE L'API ANNONCE (branchée ou coupée), la même lecture que le volet du panneau. ⚠️ L'onglet reste
   * affiché quand il est la source en cours (brouillon repris, annonce pas encore lue) : sinon aucun onglet ne serait
   * actif au-dessus d'une liste affichée.
   */
  const boutique = useSegments(tenantId)?.boutique ?? null;
  const shopifyVisible = boutique !== null || audience.source === 'shopify';
  /** Le prédicat partagé, jamais un `source === 'webhook'` de plus : cf. `auFilDeLEau`. */
  const fil = auFilDeLEau(audience);

  return (
    <section data-testid="etape-audience" className="w-full">
      <TitrePage>{t('Audience', 'Audience')}</TitrePage>
      <p className="mt-1 text-sm text-ink-500">
        {t('Les contacts sans consentement marketing et ceux qui sont bloqués sont écartés à la création, quel que soit ce choix.', 'Contacts without marketing consent and blocked contacts are left out at creation, whatever you choose here.')}
      </p>

      {/* Sélecteur de SOURCE, mêmes entrées et même geste que l'écran en service. Le webhook est rangé
          derrière les trois autres parce qu'il n'est pas une quatrième façon de constituer une liste :
          c'est l'ABSENCE de liste, et la campagne reste ouverte au lieu de partir sur un ensemble figé. */}
      <div className="mt-4 inline-flex gap-1 rounded-controle bg-ink-100 p-1 text-sm" data-testid="audience-sources">
        <BoutonSource
          actif={audience.source === 'crm'}
          desactive={importEnCours}
          onClick={() => choisirSource('crm')}
          libelle={t('Liste de contacts', 'Contact list')}
          icone={<Icone nom="carnet" taille="petite" />}
        />
        <BoutonSource
          actif={audience.source === 'fichier'}
          desactive={importEnCours}
          onClick={() => choisirSource('fichier')}
          libelle={t('Import fichier', 'File import')}
          icone={<Icone nom="fichier" taille="petite" />}
        />
        {/* ⚠️ HUBSPOT N'APPARAÎT PAS QUAND LE CONNECTEUR EST ÉTEINT (demande de Julien du 2026-08-26) :
            un bouton grisé pour une intégration qu'on n'a pas est du bruit, pas une information. En
            PAUSE, en revanche, il s'affiche grisé AVEC sa raison : l'empêchement est levable. */}
        {hubspotVisible && (
          <BoutonSource
            actif={audience.source === 'hubspot'}
            desactive={importEnCours || capacites.hubspotEnPause}
            onClick={() => choisirSource('hubspot')}
            libelle="HubSpot"
            icone={<span aria-hidden="true"><LogoHubSpot className="h-3.5 w-3.5" /></span>}
            aide={capacites.hubspotEnPause ? t('Synchronisation HubSpot en pause. Réactivez-la sur l’accueil.', 'HubSpot sync is paused. Turn it back on from Home.') : undefined}
            testId="audience-source-hubspot"
          />
        )}
        {/* ⚠️ SHOPIFY N'APPARAÎT QU'AVEC UNE BOUTIQUE, comme HubSpot sans connecteur. Coupée, il reste cliquable :
            les filtres lisent les commandes déjà enregistrées, ils n'appellent pas Shopify au clic. */}
        {shopifyVisible && (
          <BoutonSource
            actif={audience.source === 'shopify'}
            desactive={importEnCours}
            onClick={() => choisirSource('shopify')}
            libelle={boutique?.plateforme === 'woocommerce' ? 'WooCommerce' : 'Shopify'}
            icone={boutique?.plateforme === 'woocommerce'
              ? <Icone nom="boutique" taille="petite" className="text-ink-500" />
              : <span aria-hidden="true"><LogoShopify className="h-3.5 w-3.5" /></span>}
            aide={boutique?.coupeeLe ? t(`Boutique débranchée le ${formatDate(boutique.coupeeLe, locale)} : les filtres lisent les commandes déjà enregistrées.`, `Store disconnected on ${formatDate(boutique.coupeeLe, locale)}: the filters read the orders already recorded.`) : undefined}
            testId="audience-source-shopify"
          />
        )}
        <BoutonSource
          actif={fil}
          desactive={importEnCours}
          onClick={() => choisirSource('webhook')}
          libelle={t('Au fil de l’eau', 'As they arrive')}
          icone={<Icone nom="webhook" taille="petite" />}
          testId="audience-source-webhook"
        />
      </div>

      <div className="mt-3 w-full">
        {fil ? (
          <SourceWebhook
            tenantId={tenantId}
            webhookId={audience.webhookId}
            onChange={(webhookId) => modifier({ webhookId })}
            category={etat.category}
          />
        ) : audience.source === 'fichier' ? (
          <CsvImport
            tenantId={tenantId}
            requireTag
            onImported={({ tags }) => apresImport(tags)}
            onBusyChange={setImportEnCours}
          />
        ) : audience.source === 'hubspot' ? (
          <HubspotListImport
            tenantId={tenantId}
            onImported={({ tags }) => apresImport(tags)}
            onBusyChange={setImportEnCours}
          />
        ) : (
          <ListeDestinataires
            tenantId={tenantId}
            page={page}
            filtres={audience.filtres}
            onFiltres={(filtres) => modifier({ filtres })}
            selection={audience.selection}
            onSelection={(selection) => modifier({ selection })}
            userFields={references.userFields}
            tagSuggestions={references.tags.map((tc) => tc.tag)}
            voletShopifyOuvert={audience.source === 'shopify'}
            bandeaux={selectionReduite !== null ? (
              /* 🔴 LA SÉLECTION REPRISE A MAIGRI DEPUIS. On le DIT : revenir sur un brouillon qui vise
                 moins de monde qu'on ne l'a laissé, sans explication, est pire que de tout recocher,
                 parce qu'on ne s'en aperçoit pas. */
              <div data-testid="selection-reduite" className="mb-2 flex items-start justify-between gap-2 rounded-controle bg-alerte-50 px-3 py-2 text-xs text-ink-900">
                <span>
                  {t(`${selectionReduite} contact(s) de votre sélection ne sont plus là (supprimés, ou sortis de ces filtres depuis). Le reste est bien resté coché.`,
                    `${selectionReduite} contact(s) of your selection are gone (deleted, or no longer matching these filters). The rest is still ticked.`)}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectionReduite(null)}
                  aria-label={t('Fermer', 'Close')}
                  className="shrink-0 leading-none text-ink-400 hover:text-ink-900"
                ><Icone nom="fermer" taille="petite" /></button>
              </div>
            ) : undefined}
          />
        )}
      </div>

      {/*
        ⚠️ LE COMPTE RESTE AFFICHÉ HORS DE LA SOURCE CRM, et il dit alors ce qu'il sait. Un import en
        cours ne change pas encore l'audience : le masquer ferait croire qu'il n'y en a plus.
      */}
      <p className="mt-4 text-sm text-ink-900" data-testid="audience-compte">
        {/* 🔴 AU FIL DE L'EAU, IL N'Y A RIEN À COMPTER, ET UN CHIFFRE Y SERAIT UN MENSONGE : la campagne
            n'envoie à personne qui soit déjà là, elle prend les arrivants à partir de son lancement. */}
        {fil
          ? <span className="text-ink-500">{t('Aucune liste : chaque contact qui arrivera par cette adresse recevra le message.', 'No list: every contact who arrives through this address will receive the message.')}</span>
          : !audienceParListe(audience)
          ? <span className="text-ink-500">{t('L’import choisira les contacts : ils seront visés par leur étiquette.', 'The import will choose the contacts: they will be targeted by their tag.')}</span>
          : page.enCours
            ? t('Comptage...', 'Counting...')
            : page.total === null
              // ⚠️ UNE LECTURE EN ÉCHEC N'AFFICHE PAS ZÉRO. Zéro est une réponse (« personne ne
              // correspond ») ; la confondre avec une panne ferait croire à une audience vide alors que
              // l'écran n'a simplement pas pu compter.
              ? <span className="text-alerte">{t('Le nombre de contacts n’a pas pu être lu.', 'The number of contacts could not be read.')}</span>
              : <><b>{fmtNum(retenus, locale)}</b> {t('contacts retenus', 'contacts selected')}</>}
      </p>
    </section>
  );
}

/**
 * Un bouton de source, dont le NOM ACCESSIBLE est exactement son libellé.
 *
 * ⚠️ Même invariant que les radios des étapes 2 et 3 : rien d'autre que le libellé, sinon aucune requête
 * par rôle ne peut désigner la commande sans réciter sa phrase entière.
 */
function BoutonSource({
  actif, desactive, onClick, libelle, icone, aide, testId,
}: {
  actif: boolean;
  /** Masquée aux lecteurs d'écran : le nom accessible reste le libellé, et lui seul. */
  icone?: React.ReactNode;
  desactive?: boolean;
  onClick: () => void;
  libelle: string;
  aide?: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      disabled={desactive === true}
      aria-pressed={actif}
      onClick={onClick}
      {...(aide ? { title: aide } : {})}
      {...(testId ? { 'data-testid': testId } : {})}
      className={`inline-flex items-center gap-1.5 rounded-controle px-2.5 py-1 disabled:cursor-not-allowed disabled:opacity-40 ${actif ? 'bg-white font-medium text-brand-700' : 'text-ink-500 hover:text-ink-900'}`}
    >
      {icone}
      {libelle}
    </button>
  );
}
