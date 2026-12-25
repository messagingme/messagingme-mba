'use client';

import { useState, type ReactNode } from 'react';
import { Icone } from '@/components/Icone';
import { useLocale, useT } from '@/lib/i18n';
import { fmtNum } from '@/lib/format';
import type { LigneOffre } from '@/lib/offre';
import { nombreOutilsMcp, nombrePointsApi } from '@/lib/outils-par-formule';
import { TARIFS_HT, type Devise } from '@/lib/partage/devises';
import { prixEn } from '@/lib/prix';
import { SUR_DEVIS, prixDeLaCarte, type CARTES_OFFRE, type FormuleChoisie } from '@/lib/questions-numero';

/**
 * LA CARTE D'UNE FORMULE, au premier écran du tunnel (Julien, 2026-12-23) : « les cases plus hautes », « leur design
 * homogénéisé », « le prix symétrique à toutes les cases », « chaque card son code couleur », « quand on hover, le détail ».
 *
 * Le même gabarit pour toutes : une tête de couleur (la pastille, le nom et à qui elle sert, le prix), puis ce qu'elle
 * apporte DE PLUS que la précédente. La carte prend ses deux rangées à la grille du carrousel (`subgrid`, `ChoixOffre`) :
 * toutes les têtes ont la hauteur de la plus haute, et les prix restent sur une ligne, avec ou sans pastille, dans toutes les
 * langues (l'allemand passe « Sans carte bancaire » à la ligne).
 *
 * Les couleurs sont celles du logo : le vert et le bleu de ses chevrons pour Free et Solo, le marine de sa bulle pour Pro.
 *
 * 🔴 AUCUNE LIMITE RECOPIÉE : utilisateurs, contacts, envois, historique et widgets viennent de la grille que rend l'API
 * (`vue.grille`). Une ligne qu'elle ne porte pas ne se montre pas. Les outils MCP et les points d'API (Julien, 2026-12-24,
 * « pour montrer la diff entre free et solo ») viennent de la table émise depuis le serveur (`formule-des-outils.ts`), avec ce
 * que la formule ajoute à la précédente ; y toucher ouvre le tableau des outils, formule par formule (`surOutils`).
 *
 * Au survol de la carte, ses chiffres prennent la place de la liste : les deux partagent la même cellule, donc la carte ne
 * change pas de taille et le bouton ne bouge pas. Une place réservée sous la liste laissait un grand vide au repos et poussait
 * les boutons hors de l'écran. Au doigt et au clavier, « Le détail » fait le même échange.
 */
type Carte = (typeof CARTES_OFFRE)[number];

export const TEINTES: Readonly<Record<FormuleChoisie, { tete: string; bord: string; coche: string; survol: string; bouton: string }>> = {
  free: {
    tete: 'bg-succes-400 text-navy-800', bord: 'border-succes-400', coche: 'text-succes-600', survol: '[@media(hover:hover)_and_(pointer:fine)]:group-hover/carte:bg-succes-50 data-[ouvert=true]:bg-succes-50',
    bouton: 'border-2 border-succes-600 bg-white text-succes-700 hover:bg-succes-50 active:bg-succes-100 disabled:hover:bg-white',
  },
  solo: {
    tete: 'bg-brand-400 text-navy-900', bord: 'border-brand-400', coche: 'text-brand-600', survol: '[@media(hover:hover)_and_(pointer:fine)]:group-hover/carte:bg-brand-50 data-[ouvert=true]:bg-brand-50',
    bouton: 'border-2 border-brand-600 bg-brand-600 text-white hover:bg-brand-700 active:bg-brand-800 disabled:hover:bg-brand-600',
  },
  pro: {
    tete: 'bg-navy-600 text-white', bord: 'border-navy-600', coche: 'text-navy-600', survol: '[@media(hover:hover)_and_(pointer:fine)]:group-hover/carte:bg-navy-50 data-[ouvert=true]:bg-navy-50',
    bouton: 'border-2 border-navy-600 bg-navy-600 text-white hover:bg-navy-800 active:bg-navy-900 disabled:hover:bg-navy-600',
  },
  business: {
    tete: 'bg-violet text-white', bord: 'border-violet', coche: 'text-violet', survol: '[@media(hover:hover)_and_(pointer:fine)]:group-hover/carte:bg-violet/10 data-[ouvert=true]:bg-violet/10',
    bouton: 'border-2 border-violet bg-white text-violet hover:bg-violet/10 active:bg-violet/20',
  },
  entreprise: {
    tete: 'bg-alerte-500 text-navy-900', bord: 'border-alerte-500', coche: 'text-alerte-700', survol: '[@media(hover:hover)_and_(pointer:fine)]:group-hover/carte:bg-alerte-50 data-[ouvert=true]:bg-alerte-50',
    bouton: 'border-2 border-alerte-700 bg-white text-alerte-700 hover:bg-alerte-50 active:bg-alerte-100',
  },
};

/** Un outil d'où se pilote la formule Free : son logo tel que sa marque le fournit, et son nom. */
function Outil({ src, nom }: { src: string; nom: string }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-controle border border-ink-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-ink-900">
      {/* eslint-disable-next-line @next/next/no-img-element -- un fichier de `public/`, sans transformation à faire */}
      <img src={src} alt="" width={20} height={20} className="h-5 w-5" />
      {nom}
    </span>
  );
}

export function CarteFormule({ carte, devise, ligne, contactsFree, soloEnVente, pastille, sansCarte, nomTransition, surOutils }: {
  carte: Carte;
  /** La devise de l'espace : celle de ses prix. */
  devise: Devise;
  /** Ses chiffres, dans la grille de l'API ; absente (une API d'avant cette formule), la carte n'en montre aucun. */
  ligne: LigneOffre | undefined;
  /** Les contacts de Free, pour dire ce que Solo y ajoute. */
  contactsFree: number | null;
  /** Le Solo hors vente n'a pas de carte : Pro se dit alors par rapport à Free, console comprise. */
  soloEnVente: boolean;
  /** L'essai de la formule, seulement à un espace qui y a droit. */
  pastille: string | null;
  sansCarte: boolean;
  /** La carte choisie glisse vers l'étape 1 : le nom de transition qu'elles partagent (`ChoixOffre`). */
  nomTransition?: string;
  /** Ouvre le tableau des outils, formule par formule. */
  surOutils: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const { offre } = carte;
  const teinte = TEINTES[offre];
  const [ouvert, setOuvert] = useState(false);
  const l = ligne?.limites;
  const prix = prixDeLaCarte(offre, devise);
  const nom = t(carte.titre.fr, carte.titre.en);
  const n = (v: number): string => fmtNum(v, locale);
  const nombre = (v: number | null): string => (v === null ? t('Sans limite', 'No limit') : n(v));

  const pourQui: Record<FormuleChoisie, string> = {
    free: t('Pour brancher vos outils', 'To plug in your tools'),
    solo: carte.note ? t(carte.note.fr, carte.note.en) : '',
    pro: t('Pour une équipe', 'For a team'),
    business: t('Pour une équipe qui grandit', 'For a growing team'),
    entreprise: t('Pour les grands volumes', 'For large volumes'),
  };
  const enPlusDe: Record<FormuleChoisie, string> = {
    free: t('Vous pilotez WhatsApp depuis :', 'You run WhatsApp from:'),
    solo: t('Tout Free, et en plus :', 'Everything in Free, plus:'),
    pro: soloEnVente ? t('Tout Solo, et en plus :', 'Everything in Solo, plus:') : t('Tout Free, et en plus :', 'Everything in Free, plus:'),
    business: t('Tout Pro, et en plus :', 'Everything in Pro, plus:'),
    entreprise: t('Tout Business, et en plus :', 'Everything in Business, plus:'),
  };
  // Jamais « sans IDE ni code » (Julien, 2026-12-24) : on lirait que Claude Code s'arrête à la formule Free, alors qu'il reste dans toutes.
  const laConsole = <strong key="console" className="font-semibold text-ink-900">{t('Toute la console Messaging Me', 'The full Messaging Me console')}</strong>;
  const apports: Record<FormuleChoisie, ReadonlyArray<ReactNode | null>> = {
    free: [
      t('Ou votre IDE (Cursor, VS Code…)', 'Or your IDE (Cursor, VS Code…)'),
      t('Par notre MCP ou une clé API', 'Through our MCP server or an API key'),
    ],
    solo: [
      laConsole,
      <button key="outils" type="button" onClick={surOutils} tabIndex={ouvert ? -1 : 0} data-testid="formule-outils-avantage" className="text-start underline decoration-dotted underline-offset-4">
        {t(`Claude Code : ${n(nombreOutilsMcp('solo'))} outils contre ${n(nombreOutilsMcp('free'))}`, `Claude Code: ${n(nombreOutilsMcp('solo'))} tools instead of ${n(nombreOutilsMcp('free'))}`)}
      </button>,
      t('L’Inbox, pour répondre à vos clients', 'The Inbox, to reply to your customers'),
      t('Des scénarios qui répondent à votre place', 'Scenarios that reply for you'),
      t('Des agents IA, créés en discutant', 'AI agents, built by chatting'),
      t('Vos tableaux de bord', 'Your dashboards'),
      l && l.contacts !== null && contactsFree !== null && l.contacts > contactsFree
        ? t(`${n(l.contacts)} contacts au lieu de ${n(contactsFree)}`, `${n(l.contacts)} contacts instead of ${n(contactsFree)}`) : null,
    ],
    pro: [
      soloEnVente ? null : laConsole,
      l && l.utilisateurs !== null
        ? <strong key="equipe" className="font-semibold text-ink-900">{t(`${n(l.utilisateurs)} utilisateurs dans la même Inbox`, `${n(l.utilisateurs)} users in the same Inbox`)}</strong> : null,
      l && l.envoisModelesMois === null && l.automations === null ? t('Envois et automations sans limite', 'Unlimited sends and automations') : null,
      l?.numeroInclus ? t('Un numéro WhatsApp inclus', 'A WhatsApp number included') : null,
      l && l.contacts !== null ? t(`${n(l.contacts)} contacts`, `${n(l.contacts)} contacts`) : null,
    ],
    business: [
      <strong key="mba" className="font-semibold text-ink-900">{t('Le Meta Business Agent', 'The Meta Business Agent')}</strong>,
      t('HubSpot relié à vos conversations', 'HubSpot linked to your conversations'),
      t('Des groupes, et les conversations réparties', 'Groups, and conversations shared out'),
      l && l.contacts !== null ? t(`${n(l.contacts)} contacts`, `${n(l.contacts)} contacts`) : null,
    ],
    entreprise: [
      <strong key="pubs" className="font-semibold text-ink-900">{t('Les publicités Click-to-WhatsApp', 'Click-to-WhatsApp ads')}</strong>,
      t('Le RCS en plus de WhatsApp', 'RCS on top of WhatsApp'),
      t('Salesforce, Dynamics et Batch', 'Salesforce, Dynamics and Batch'),
      l && l.contacts === null && l.utilisateurs === null ? t('Contacts et utilisateurs sans limite', 'Unlimited contacts and users') : null,
    ],
  };

  // La carte d'avant, à laquelle cette formule se compare ; Free n'en a pas.
  const precedente: Partial<Record<FormuleChoisie, FormuleChoisie>> = { solo: 'free', pro: soloEnVente ? 'solo' : 'free', business: 'pro', entreprise: 'business' };
  const avant = precedente[offre];
  const outils = (compte: (f: FormuleChoisie) => number): { valeur: string; plus: number; tableau: true } =>
    ({ valeur: n(compte(offre)), plus: avant ? compte(offre) - compte(avant) : 0, tableau: true });

  const chiffres: Array<{ cle: string; libelle: string; valeur: string; plus?: number; tableau?: true }> = l ? [
    { cle: 'contacts', libelle: t('Contacts', 'Contacts'), valeur: nombre(l.contacts) },
    { cle: 'utilisateurs', libelle: t('Utilisateurs', 'Users'), valeur: nombre(l.utilisateurs) },
    { cle: 'modeles', libelle: t('Modèles par mois', 'Templates a month'), valeur: nombre(l.envoisModelesMois) },
    { cle: 'automations', libelle: t('Automations', 'Automations'), valeur: nombre(l.automations) },
    { cle: 'historique', libelle: t('Historique', 'History'), valeur: l.conservationJours === 0 ? t('Sans limite', 'No limit') : t(`${l.conservationJours} jours`, `${l.conservationJours} days`) },
    ...(l.widgets === undefined ? [] : [{ cle: 'widgets', libelle: t('Widgets WhatsApp', 'WhatsApp widgets'), valeur: nombre(l.widgets) }]),
    { cle: 'numero', libelle: t('Numéro fourni', 'Number provided'), valeur: l.numeroInclus
      // Pendant l'essai du Pro, le numéro se paie (`PRIX_NUMERO_FOURNI.pro`).
      ? (offre === 'pro' && pastille ? t('Inclus après l’essai', 'Included after the trial') : t('Inclus', 'Included'))
      : t(`${prixEn(TARIFS_HT[devise].numero.mois, devise)} par mois`, `${prixEn(TARIFS_HT[devise].numero.mois, devise)} a month`) },
    { cle: 'mcp', libelle: t('Outils MCP', 'MCP tools'), ...outils(nombreOutilsMcp) },
    { cle: 'api', libelle: t('Points d’API', 'API endpoints'), ...outils(nombrePointsApi) },
  ] : [];

  /** Ce que la pastille dit en tête : la durée de Free, l'essai de Solo et de Pro, l'accompagnement des deux dernières. */
  const accompagnement: Partial<Record<FormuleChoisie, string>> = {
    business: t('Démarrage accompagné', 'Guided start'),
    entreprise: t('Un interlocuteur dédié', 'A dedicated account manager'),
  };

  return (
    <div
      data-testid={`carte-offre-${offre}`}
      className={`group/carte row-span-2 grid grid-rows-subgrid overflow-hidden rounded-carte border-2 bg-white ${teinte.bord}`}
      style={nomTransition ? { viewTransitionName: nomTransition } : undefined}
    >
      <div className={`flex flex-col px-5 pb-4 pt-4 ${teinte.tete}`}>
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pb-3 text-sm font-semibold empty:hidden">
          {offre === 'free' && carte.unite && (
            <span data-testid="formule-duree" className="rounded-full bg-white px-3 py-1 text-ink-900 max-sm:px-2.5 first-letter:uppercase">{t(carte.unite.fr, carte.unite.en)}</span>
          )}
          {accompagnement[offre] && <span className="rounded-full bg-white px-3 py-1 text-ink-900 max-sm:px-2.5">{accompagnement[offre]}</span>}
          {pastille && <span data-testid="carte-offre-essai" className="rounded-full bg-white px-3 py-1 text-ink-900 max-sm:px-2.5">{pastille}</span>}
          {sansCarte && <span data-testid="offre-sans-carte" className="text-xs">{t('Sans carte bancaire', 'No credit card')}</span>}
        </p>
        {/* Collés au bas de la tête : la même ligne pour tous les noms, et pour tous les prix. */}
        <div className="mt-auto text-lg font-bold leading-tight">{nom}</div>
        <p className="text-sm">{pourQui[offre]}</p>
        <p data-testid={`formule-prix-${offre}`} className="mt-3 flex items-baseline gap-2">
          {/* « Sur devis » est un texte : plus petit, il tient sur une ligne dans toutes les langues, à la hauteur des prix. */}
          <span className={`font-bold tracking-tight ${offre === 'entreprise' ? 'text-2xl leading-9' : 'text-4xl leading-none'}`}>{prix === null ? t(SUR_DEVIS.fr, SUR_DEVIS.en) : prixEn(prix, devise)}</span>
          {offre !== 'entreprise' && <span className="text-sm">{t('par mois', 'a month')}</span>}
        </p>
      </div>

      <div data-ouvert={ouvert} className={`relative grid px-5 pb-5 pt-4 transition-colors duration-200 ${teinte.survol}`}>
        {/* Un lecteur d'écran ne lit que ce qui se voit sans souris : la liste, ou les chiffres une fois ouverts. */}
        <div aria-hidden={ouvert} className={`col-start-1 row-start-1 transition-opacity duration-200 motion-reduce:transition-none ${ouvert ? 'opacity-0' : chiffres.length > 0 ? '[@media(hover:hover)_and_(pointer:fine)]:group-hover/carte:opacity-0' : ''}`}>
          <p className={`text-sm font-semibold text-ink-900 ${chiffres.length > 0 ? 'pe-20' : ''}`}>{enPlusDe[offre]}</p>
          {offre === 'free' && (
            <p className="mt-2.5 flex flex-wrap gap-2">
              <Outil src="/logos/claude-code.svg" nom="Claude Code" />
              <Outil src="/logos/codex.svg" nom="Codex" />
            </p>
          )}
          <ul className="mt-2.5 space-y-2 text-sm text-ink-700">
            {apports[offre].map((a, i) => a && (
              <li key={i} className="flex gap-2"><Icone nom="valide" taille="nav" className={`mt-px ${teinte.coche}`} /><span>{a}</span></li>
            ))}
          </ul>
        </div>
        {chiffres.length > 0 && (
          <>
            <div
              data-testid={`formule-detail-${offre}`}
              aria-hidden={!ouvert}
              className={`col-start-1 row-start-1 transition-opacity duration-200 motion-reduce:transition-none ${ouvert ? '' : 'pointer-events-none opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover/carte:pointer-events-auto [@media(hover:hover)_and_(pointer:fine)]:group-hover/carte:opacity-100'}`}
            >
              <p className="pe-20 text-sm font-semibold text-ink-900">{t(`${nom} en chiffres`, `${nom} in numbers`)}</p>
              <dl className="mt-1.5 divide-y divide-ink-900/10 text-sm">
                {chiffres.map((c) => (
                  <div key={c.cle} className="relative flex items-baseline justify-between gap-3 py-[3px] [@media(hover:hover)_and_(pointer:fine)]:py-px">
                    <dt className="text-ink-700">
                      {/* Toute la ligne s'appuie (`after:inset-0`). Fermé, le détail ne se voit qu'à la souris : hors du parcours au clavier. */}
                      {c.tableau
                        ? <button type="button" onClick={surOutils} tabIndex={ouvert ? 0 : -1} data-testid={`formule-outils-${c.cle}-${offre}`} className="text-start underline decoration-dotted underline-offset-4 after:absolute after:inset-0">{c.libelle}</button>
                        : c.libelle}
                    </dt>
                    <dd className="text-end font-semibold text-ink-900">
                      {c.plus ? <span className={`me-1.5 text-xs font-bold ${teinte.coche}`}>+{n(c.plus)}</span> : null}{c.valeur}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
            {/* Une zone d'appui plus large que le mot, pour le doigt. Sous la souris, le survol montre déjà les chiffres : le
                bouton s'efface, il ne ferait plus rien de visible. */}
            <button
              type="button" aria-expanded={ouvert} onClick={() => setOuvert((v) => !v)} data-testid={`formule-voir-detail-${offre}`}
              className="absolute end-2 top-1.5 rounded-controle px-3 py-2.5 text-xs font-semibold text-ink-700 underline decoration-dotted underline-offset-4 [@media(hover:hover)_and_(pointer:fine)]:group-hover/carte:pointer-events-none [@media(hover:hover)_and_(pointer:fine)]:group-hover/carte:opacity-0"
            >
              {ouvert ? t('Fermer', 'Close') : t('Le détail', 'Details')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
