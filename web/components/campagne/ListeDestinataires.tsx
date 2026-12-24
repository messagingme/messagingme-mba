'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ContactFilterPanel } from '@/components/ContactFilterPanel';
import { contactIdentity, queryContacts, countContacts, type Contact, type ContactFilters, type UserFieldDef } from '@/lib/api';
import { filtersActive } from '@/lib/contact-filters';
import { horsVisiteurs } from '@/lib/partage/contact-filters';
import { useVisiteursDuSite } from '@/lib/use-champs-filtrables';
import { useT } from '@/lib/i18n';
import { basculerContact, basculerLignesAffichees, estRetenu, nbRetenus, selectionTout, selectionVide, type SelectionContacts } from '@/lib/selection-contacts';
import { Bouton } from '@/components/Bouton';
// Le pied de liste PARTAGÉ avec le mini-CRM : même échelle de tailles, mêmes mots (cf. son docblock).
import { Pagination, TAILLES_PAGE, type TaillePage } from '@/components/Pagination';

/**
 * LA SÉLECTION DES DESTINATAIRES DANS LE MINI-CRM : les filtres, le compteur, et les cases à cocher.
 *
 * 🔴 POURQUOI C'EST UN COMPOSANT PARTAGÉ (2026-09-13). L'étape Audience de l'assistant a été livrée
 * RÉDUITE : deux boutons radio (« tous » / « ceux qui portent un de ces tags ») là où l'écran qu'elle
 * remplace offre les filtres complets du mini-CRM, les exclusions, l'import de fichier, les listes
 * HubSpot et la sélection ligne à ligne. Un écran qui sait faire MOINS que celui qu'il remplace n'est
 * pas un remplaçant, et la recopier aurait donné une seconde définition de l'audience, donc une
 * divergence programmée le jour où l'une des deux gagne un cas.
 *
 * ⚠️ CONTRÔLÉ : il ne garde AUCUNE décision de l'utilisateur. Les filtres et ce qui est coché vivent
 * chez l'appelant (l'état de l'assistant, ou les états du formulaire en service, qui les enregistre
 * dans son brouillon). Il ne porte que ce qui se DÉDUIT de `tenantId` + filtres : la page de contacts
 * et le total, que les deux écrans calculeraient de la même façon.
 */

/** Ce que le chargement d'une page de contacts rend à l'écran qui l'affiche. */
export interface PageDeContacts {
  contacts: Contact[];
  /** Le total SERVEUR, pas le nombre de lignes ramenées. `null` = inconnu (jamais « zéro »). */
  total: number | null;
  enCours: boolean;
  /** La page affichée : son rang (0 = la première) et sa taille, comme le mini-CRM les tient. */
  page: number;
  taille: TaillePage;
  changerPage: (page: number) => void;
  changerTaille: (taille: TaillePage) => void;
}

/** La sélection restaurée d'un brouillon, à appliquer au PREMIER chargement et à lui seul. */
export interface RestaurationSelection {
  selected: Set<string>;
  exclus: Set<string>;
}

/**
 * LA TAILLE DE PAGE DE DÉPART : celle du mini-CRM, parce que c'est la même liste de contacts (demande de Julien,
 * 2026-11-30, « comme dans le mini crm »). L'écran ramenait 500 lignes d'un bloc ; il en ramène une PAGE.
 *
 * ⚠️ CE QUI N'A PAS CHANGÉ : au-delà de la page, on vise par INTENTION (`toutFiltre`), jamais par une liste
 * d'identifiants rapatriés, parce que c'est exactement ce que l'audit du 2026-09-02 a fermé.
 */
const TAILLE_PAR_DEFAUT: TaillePage = TAILLES_PAGE[0];

/** Délai avant qu'un changement de filtre parte en requête. Une frappe ne doit pas faire une requête. */
const DELAI_FILTRES_MS = 350;

/**
 * LA PAGE DE CONTACTS QUE LES FILTRES DÉCRIVENT, rechargée en DEBOUNCE, et la sélection qui suit.
 *
 * 🔴 LE CHARGEMENT RECOCHE, ET C'EST DÉLIBÉRÉ : des filtres qui changent désignent un AUTRE ensemble,
 * donc la sélection d'avant ne veut plus rien dire. Les exclusions partent pour la même raison. Le mode
 * « tout ce qui correspond », lui, RESTE : il suit les filtres, c'est son sens.
 *
 * 🔴 MAIS TOURNER UNE PAGE NE RECOCHE RIEN (2026-11-30), et c'est la moitié invisible du lot des pages. Une
 * autre page du MÊME ensemble n'est pas un autre ensemble : y appliquer la remise à zéro effacerait les
 * décochages de la page d'avant, donc la campagne partirait à des gens qui venaient d'en être retirés, sans
 * que rien ne le dise. La remise à zéro est attachée à l'ENSEMBLE (espace + filtres), pas au chargement.
 *
 * ⚠️ LES RAPPELS SONT LUS DANS DES REFS, jamais mis en dépendance : `onSelection` est une fermeture
 * recréée à chaque rendu de l'appelant, et la mettre en dépendance relancerait le chargement en boucle,
 * donc une requête par rendu sur un plafond de débit partagé avec toute la console.
 */
export function useContactsFiltres(opts: {
  tenantId: string;
  filtres: ContactFilters;
  /** Faux quand un autre panneau est affiché (import de fichier, HubSpot) : rien à charger. */
  actif: boolean;
  selection: SelectionContacts;
  onSelection: (s: SelectionContacts) => void;
  /**
   * La sélection d'un brouillon repris, dans une REF que ce chargement CONSOMME (il la remet à `null`).
   * Absente = comportement normal. Elle servait à la reprise d'un brouillon dans l'ancien formulaire.
   */
  restauration?: React.MutableRefObject<RestaurationSelection | null>;
  /** Combien de contacts de la sélection restaurée ont disparu. `null` = rien à signaler. */
  onReduite?: (n: number | null) => void;
}): PageDeContacts {
  const { tenantId, filtres, actif } = opts;
  /**
   * Un espace où le chat du site est ouvert compte aussi ses visiteurs, à qui aucune campagne n'écrit : la liste et le total se
   * demandent sans eux. ⚠️ Hors de l'ENSEMBLE plus bas : cette réponse arrive après les filtres, et un ensemble neuf jetterait
   * la sélection d'un brouillon repris.
   */
  const visiteursDuSite = useVisiteursDuSite(tenantId);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  /**
   * ⚠️ VRAI AU PREMIER RENDU, ET CE N'EST PAS COSMÉTIQUE. Le chargement ne démarre que dans l'effet : à
   * `false`, le tout premier rendu montre un total inconnu SANS chargement en cours, c'est-à-dire
   * exactement la signature d'un comptage en échec. L'écran clignotait « le nombre n'a pas pu être lu »
   * avant d'afficher le bon nombre. Un panneau inactif, lui, repasse à `false` dans le même effet.
   */
  const [enCours, setEnCours] = useState(true);
  const [page, setPage] = useState(0);
  const [taille, setTaille] = useState<TaillePage>(TAILLE_PAR_DEFAUT);

  // Anti-course : n'appliquer qu'une réponse à jour (une plus récente peut la doubler entre-temps).
  const seqRef = useRef(0);
  const vivantRef = useRef(true);
  // ⚠️ REMIS À VRAI AU MONTAGE, pas seulement mis à faux au démontage : en développement, React monte,
  // démonte puis REMONTE chaque composant. Un drapeau qui ne se relève pas resterait faux pour toujours
  // et le second montage n'afficherait plus jamais un seul contact, sans la moindre erreur.
  useEffect(() => { vivantRef.current = true; return () => { vivantRef.current = false; }; }, []);

  // ⚠️ MIS À JOUR DANS UN EFFET, pas pendant le rendu : écrire dans une ref en plein rendu est ce que
  // React interdit, et l'effet tombe de toute façon bien avant que la minuterie de 350 ms ne lise.
  const rappels = useRef(opts);
  useEffect(() => { rappels.current = opts; });

  /**
   * L'ENSEMBLE dont le chargement fait partie : l'espace et les filtres, jamais la page.
   *
   * ⚠️ UNE REF ET NON UN ÉTAT : elle n'est lue qu'À L'INTÉRIEUR du chargement, pour savoir s'il ouvre un
   * ensemble neuf (la sélection se remet à zéro) ou tourne une page du même (on n'y touche pas). En état,
   * elle provoquerait un rendu de plus, donc un second chargement, à chaque frappe dans les filtres.
   */
  const ensembleRef = useRef<string | null>(null);

  // Des filtres neufs ramènent à la première page, comme dans le mini-CRM : sans ça, « 41 à 60 sur 12 ».
  // Déclaré AVANT le chargement, pour que sa minuterie soit annulée plutôt que de charger deux fois.
  useEffect(() => { setPage(0); }, [tenantId, filtres]);

  useEffect(() => {
    if (!actif) { setEnCours(false); return; }
    setEnCours(true);
    const ensemble = `${tenantId}|${JSON.stringify(filtres)}`;
    // 🔴 UNE PAGE TOURNÉE N'ATTEND PAS : le debounce existe pour qu'une FRAPPE dans les filtres ne parte pas
    // en requête par lettre. Un clic sur « Page d'après » est déjà une intention complète.
    const delai = ensemble === ensembleRef.current ? 0 : DELAI_FILTRES_MS;
    const timer = setTimeout(() => {
      const seq = ++seqRef.current;
      void (async () => {
        try {
          const vises = visiteursDuSite ? horsVisiteurs(filtres) : filtres;
          const [q, c] = await Promise.all([
            queryContacts(tenantId, vises, { limit: taille, offset: page * taille }),
            countContacts(tenantId, vises),
          ]);
          if (seq !== seqRef.current || !vivantRef.current) return; // réponse périmée ou écran quitté
          // Normalisé AVANT d'entrer dans l'état. Une réponse 200 sans le champ `contacts` (version d'API
          // en retard, route qui rend `{}`) posait `undefined` dans un état typé tableau : le `.length` du
          // rendu jetait, et React démontait TOUT l'écran. Le `catch` n'y peut rien, il n'y a aucune erreur.
          const liste = Array.isArray(q?.contacts) ? q.contacts : [];
          setContacts(liste);
          // `null` et NON `liste.length` : déduire un total des lignes ramenées inventerait un chiffre
          // plafonné par la limite de la requête, qu'on afficherait comme une vérité.
          const compte = typeof c?.total === 'number' ? c.total : null;
          setTotal(compte);
          const courant = rappels.current;
          // Ensemble NEUF (espace ou filtres) ? Sinon c'est une page du même, et la sélection ne se touche pas.
          const nouvelEnsemble = ensemble !== ensembleRef.current;
          ensembleRef.current = ensemble;
          const restauree = courant.restauration?.current ?? null;
          if (restauree) {
            // Une seule fois : le prochain changement de filtres reprend le comportement « tout coché ».
            courant.restauration!.current = null;
            /**
             * ⚠️ ON N'ÉLAGUE LA SÉLECTION REPRISE QUE SI LA PAGE MONTRE TOUT L'ENSEMBLE (2026-11-30). Borner la
             * sélection à ce qui existe encore était sûr quand la fenêtre valait 500 lignes, donc presque
             * toujours l'ensemble entier ; sur une page de 20, elle jetterait tout ce qui n'y figure pas,
             * c'est-à-dire la quasi-totalité d'un brouillon. Hors de ce cas, la sélection est reprise MOT POUR
             * MOT : un identifiant mort ne coûte qu'un compteur un peu haut, là où un élagage à l'aveugle fait
             * partir la campagne à une poignée de personnes. Les deux erreurs ne se valent pas.
             */
            const toutVisible = compte !== null && page === 0 && liste.length >= compte;
            const vivants = toutVisible
              ? new Set(liste.filter((x) => restauree.selected.has(x.id)).map((x) => x.id))
              : restauree.selected;
            courant.onReduite?.(restauree.selected.size > vivants.size ? restauree.selected.size - vivants.size : null);
            /**
             * 🔴 LES EXCLUSIONS SONT RENDUES TELLES QUELLES, ET SURTOUT PAS ÉLAGUÉES.
             *
             * Une exclusion dont le contact a disparu ne coûte qu'un compteur légèrement bas (elle ne
             * retire plus personne). Élaguer sur les lignes AFFICHÉES coûterait l'inverse : au-delà du
             * plafond d'affichage, la fenêtre change d'une session à l'autre, et une exclusion encore
             * valide en tomberait dehors. Le contact recevrait alors le message dont on l'avait retiré.
             * Les deux erreurs ne se valent pas, on garde donc tout.
             */
            courant.onSelection({ toutFiltre: courant.selection.toutFiltre, selected: vivants, exclus: restauree.exclus });
          } else if (nouvelEnsemble) {
            courant.onReduite?.(null);
            courant.onSelection({
              toutFiltre: courant.selection.toutFiltre,
              selected: new Set(liste.map((x) => x.id)),
              exclus: new Set(),
            });
          }
          setEnCours(false);
        } catch {
          if (seq !== seqRef.current || !vivantRef.current) return;
          setEnCours(false); // erreur silencieuse : on garde l'affichage précédent
        }
      })();
    }, delai);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, filtres, actif, page, taille, visiteursDuSite]);

  /**
   * CHANGER DE TAILLE REPART DE LA PREMIÈRE PAGE, comme dans le mini-CRM : passer de 100 à 20 sur la page 4
   * montrerait la dernière page en annonçant la première.
   */
  const changerTaille = (n: TaillePage): void => { setTaille(n); setPage(0); };

  return { contacts, total, enCours, page, taille, changerPage: setPage, changerTaille };
}

/**
 * L'AFFICHAGE : panneau de filtres PARTAGÉ avec le mini-CRM, compteur, et la liste à cocher.
 *
 * ⚠️ `bandeaux` PLUTÔT QUE DES PROPS D'AVERTISSEMENT : les deux écrans posent au-dessus de la liste des
 * messages qui n'appartiennent qu'à eux (récap d'import, sélection reprise qui a maigri). Les décrire
 * ici en ferait une liste à rallonger à chaque nouveau cas d'un seul des deux appelants.
 */
export function ListeDestinataires({
  tenantId, page, filtres, onFiltres, selection, onSelection, userFields, tagSuggestions, bandeaux, voletShopifyOuvert = false,
}: {
  /** L'espace : le panneau de filtres y lit les champs de la fiche qu'il peut proposer. */
  tenantId: string;
  page: PageDeContacts;
  filtres: ContactFilters;
  onFiltres: (f: ContactFilters) => void;
  selection: SelectionContacts;
  onSelection: (s: SelectionContacts) => void;
  userFields: UserFieldDef[];
  tagSuggestions: string[];
  bandeaux?: ReactNode;
  /** L'onglet « Shopify » de l'audience : le même panneau, volet Shopify ouvert. */
  voletShopifyOuvert?: boolean;
}) {
  const t = useT();
  const { contacts, total, enCours } = page;
  const retenus = nbRetenus(selection, total);
  // Un filtre est actif dès qu'une clé est posée -> distingue « aucun résultat » de « aucun contact ».
  const filtresPoses = filtersActive(filtres);

  const basculer = (id: string): void => onSelection(basculerContact(selection, id));
  /**
   * LA CASE D'EN-TÊTE DIT L'ÉTAT DE LA PAGE AFFICHÉE, et rien d'autre.
   *
   * ⚠️ ELLE LISAIT `selection.toutFiltre` EN PREMIER (2026-11-30) : vrai tant que décocher l'en-tête vidait TOUT,
   * faux depuis qu'il n'exclut que cette page. Elle restait cochée au-dessus d'une page qu'on venait de retirer.
   */
  const pageCochee = contacts.length > 0 && contacts.every((c) => estRetenu(selection, c.id));

  return (
    <div className="w-full">
      {bandeaux}
      {/* Recherche/filtres : composant PARTAGÉ avec le mini-CRM (une seule implémentation, pas deux
          moteurs de recherche parallèles qui divergent). */}
      <div className="mb-2">
        <ContactFilterPanel
          tenantId={tenantId}
          filters={filtres}
          onChange={onFiltres}
          userFields={userFields}
          tagSuggestions={tagSuggestions}
          onClear={() => onFiltres({})}
          lignes={contacts}
          voletShopifyOuvert={voletShopifyOuvert}
          sansVisiteurs
        />
      </div>

      {/* Compteur live (débounce) + contrôles de sélection sur gros volumes. */}
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-ink-900" data-testid="destinataires-total">
          {enCours || total === null ? t('… contacts', '… contacts') : t(`${total} contact(s) correspondent`, `${total} contact(s) match`)}
        </span>
        {total !== null && total > contacts.length && (
          <>
            {/* Le compte des lignes affichées a déménagé dans le pied de liste (« 1 à 20 sur 412 ») : le garder ici
                aurait donné deux endroits qui disent la même chose, dont un à tenir à jour à la main.
                « Tout sélectionner » retient l'INTENTION : aucun identifiant n'est rapatrié. */}
            <button
              type="button"
              onClick={() => onSelection(selectionTout())}
              className="rounded-controle border border-brand-300 bg-brand-50 px-2 py-0.5 font-medium text-brand-700 hover:bg-brand-100"
            >
              {t(`Tout sélectionner (${total})`, `Select all (${total})`)}
            </button>
          </>
        )}
        <Bouton variante="secondaire"
          type="button"
          onClick={() => onSelection(selectionVide())}
        >
          {t('Vider', 'Clear')}
        </Bouton>
      </div>

      {/* Le mode « tout ce qui correspond » doit se VOIR : sans cette ligne, l'écran montre des cases
          cochées et rien ne dit que la campagne en vise beaucoup plus. */}
      {selection.toutFiltre && (
        <div data-testid="campagne-cible-filtre" className="mb-2 rounded-controle border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-brand-800">
          {t(
            `Les ${retenus} contacts qui correspondent aux filtres sont visés, y compris ceux qui ne sont pas affichés ci-dessous. Décocher une ligne, ou une page entière, l’exclut.`,
            `All ${retenus} contacts matching the filters are targeted, including those not shown below. Unticking a row, or a whole page, excludes it.`,
          )}
        </div>
      )}

      {/*
        Liste des contacts correspondants : cocher/décocher affine la sélection.
        ⚠️ LA CASE D'EN-TÊTE EST HORS DE `destinataires-liste`, et c'est voulu : les e2e y désignent les lignes par leur
        rang (`getByRole('checkbox').first()`), une case de plus en tête les décalerait toutes. Même règle que l'en-tête
        du mini-CRM, et la MÊME fonction (`basculerLignesAffichees`) : cochée, elle décoche les lignes de CETTE page ;
        décochée, elle les coche ; les autres pages ne bougent pas, « Vider » reste le geste qui remet tout à zéro et
        « Tout sélectionner (N) » le seul chemin vers le total serveur.
      */}
      <div className="rounded-controle border border-ink-200">
        {contacts.length > 0 && (
          <label className="flex cursor-pointer items-center gap-2 border-b border-ink-200 bg-ink-50 px-2.5 py-1.5" data-testid="destinataires-tout">
            <input
              type="checkbox"
              checked={pageCochee}
              onChange={() => onSelection(basculerLignesAffichees(selection, contacts.map((c) => c.id)))}
              className="accent-brand-500"
            />
            <span className="text-xs font-medium text-ink-700">{pageCochee ? t('Décocher cette page', 'Untick this page') : t('Cocher cette page', 'Tick this page')}</span>
          </label>
        )}
        <div className="max-h-[22rem] divide-y divide-ink-100 overflow-y-auto" data-testid="destinataires-liste">
          {contacts.map((c) => (
            <label key={c.id} className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 hover:bg-ink-50">
              <input type="checkbox" checked={estRetenu(selection, c.id)} onChange={() => basculer(c.id)} className="accent-brand-500" />
              <span className="truncate text-sm">{c.profileName ?? contactIdentity(c)}</span>
              {(c.tags ?? []).slice(0, 3).map((tag) => (
                <span key={tag} className="shrink-0 rounded-controle bg-brand-50 px-1 text-xs text-brand-700">{tag}</span>
              ))}
              <span className="ml-auto shrink-0 font-mono text-xs text-ink-500">{c.phoneE164 ?? <span title={t('Compte WhatsApp (sans numéro)', 'WhatsApp account (no number)')}>{c.bsuid}</span>}</span>
              {c.optInStatus === 'opted_out' && <span className="shrink-0 rounded-controle bg-danger-50 px-1 text-xs text-danger-700">opt-out</span>}
            </label>
          ))}
          {contacts.length === 0 && (
            <p className="px-2.5 py-3 text-xs text-ink-500">
              {enCours ? t('Chargement…', 'Loading…')
                : filtresPoses ? t('Aucun contact ne correspond aux filtres.', 'No contact matches the filters.')
                : t('Aucun contact joignable. Importez des contacts dans l’onglet Contacts.', 'No reachable contact. Import contacts in the Contacts tab.')}
            </p>
          )}
        </div>
      </div>
      {/* LE PIED DE LISTE, le MÊME que celui du mini-CRM (`@/components/Pagination`). `nommerLesPages` : ses pas
          s'appellent ici « Page d'avant » et « Page d'après », parce que l'assistant a déjà son « Suivant ». */}
      <Pagination
        taille={page.taille}
        page={page.page}
        affiches={contacts.length}
        total={total}
        onTaille={page.changerTaille}
        onPage={page.changerPage}
        nommerLesPages
      />
      <p className="mt-1 text-xs text-ink-500">{t('Les contacts opt-out sont ignorés automatiquement pour le marketing.', 'Opted-out contacts are automatically skipped for marketing.')}</p>
    </div>
  );
}
