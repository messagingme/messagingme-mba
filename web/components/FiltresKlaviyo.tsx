'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useLocale, useT } from '@/lib/i18n';
import { bulkContactAction, type ContactFieldFilter } from '@/lib/api';
import { inputClsAuto } from '@/lib/ui';
import { formatDate } from '@/lib/day';
import { Icone } from '@/components/Icone';
import { CLES_SEGMENT, filtreSegment, valeurSegment, type SegmentsKlaviyoVises, type SuiviSegmentsVue } from '@/lib/partage/segments';
import { chargerSegmentsKlaviyo } from '@/lib/segments';
import type { IntegrationKlaviyoVue, SegmentKlaviyoVue } from '@/lib/api-klaviyo';

/** Tant qu'une synchronisation tourne, la liste se relit toutes les 5 s, deux minutes au plus. */
const RELECTURE_MS = 5_000;
const RELECTURES_MAX = 24;
/** La borne d'une étiquette Messaging Me (`LONGUEUR_MAX_ETIQUETTE`, `src/crm/poser-etiquette.ts`), pour la copie. */
const ETIQUETTE_MAX = 64;

/**
 * LE VOLET « KLAVIYO » DU PANNEAU DE FILTRES (intégration Klaviyo, lot B, livraison B2-console) : les segments que le
 * marchand a construits DANS KLAVIYO et choisi de suivre sur la carte de Tools > Intégrations (20 au plus), dont la
 * synchronisation lit les profils. Le mini-CRM et la « Liste de contacts » de l'audience d'une campagne l'affichent par le
 * même `ContactFilterPanel` ; il n'écrit que son critère (`segment_segment_klaviyo`) et rend les autres tels quels.
 *
 * 🔴 PAS DE KLAVIYO BRANCHÉ, PAS DE VOLET : masqué plutôt que grisé, comme le volet Shopify sans boutique. Un critère déjà
 * posé (un brouillon, un segment enregistré par Claude) le garde visible et OUVERT, pour qu'on voie pourquoi la liste a
 * maigri et qu'on puisse le retirer ; un segment plus lu, plus suivi ou supprimé chez Klaviyo y est refusé par le serveur,
 * qui le nomme, jamais « personne ».
 *
 * Le critère : dans TOUS les segments choisis, ou dans l'un d'eux. Un segment pas encore lu ne se cible pas. Le seul pont
 * vers les étiquettes Messaging Me est la COPIE EXPLICITE (« Copier en étiquette Messaging Me ») : posée maintenant, sans
 * suivi ensuite, sans consentement.
 */
export function FiltresKlaviyo({ tenantId, segments, onChange, suivi }: {
  tenantId: string;
  segments: ContactFieldFilter[];
  onChange: (segments: ContactFieldFilter[]) => void;
  suivi: SuiviSegmentsVue | null;
}) {
  const t = useT();
  const { locale } = useLocale();
  const posee = segmentsDe(valeurSegment(segments, CLES_SEGMENT.segmentKlaviyo));
  /** La clé posée, même illisible : elle part au serveur, qui la refuse ; le volet la montre pour qu'on la retire. */
  const aCritere = segments.some((s) => s.key === CLES_SEGMENT.segmentKlaviyo);
  /** La liste se lit si l'API l'annonce, ou si un critère est déjà posé (pour nommer ses segments). */
  const charger = suivi?.segmentsKlaviyo === true || aCritere;
  const [vue, setVue] = useState<IntegrationKlaviyoVue | null | 'chargement'>('chargement');
  const [relectures, setRelectures] = useState(0);
  const [ouvert, setOuvert] = useState(aCritere);
  const [copie, setCopie] = useState<{ segment: SegmentKlaviyoVue; nom: string; enCours: boolean; erreur: string | null } | null>(null);
  const [copiee, setCopiee] = useState<string | null>(null);

  useEffect(() => {
    if (!charger) return undefined;
    let actif = true;
    void chargerSegmentsKlaviyo(tenantId).then((r) => { if (actif) setVue(r); });
    return () => { actif = false; };
  }, [tenantId, relectures, charger]);

  const lue = vue !== null && vue !== 'chargement' ? vue : null;
  useEffect(() => {
    if (!lue?.synchro.enCours || relectures >= RELECTURES_MAX) return undefined;
    const minuterie = setTimeout(() => setRelectures((n) => n + 1), RELECTURE_MS);
    return () => clearTimeout(minuterie);
  }, [lue?.synchro.enCours, relectures]);
  useEffect(() => {
    if (aCritere) setOuvert(true);
  }, [aCritere]);

  if (!aCritere && lue?.branchee !== true) return null;

  const suivis = (lue?.segments ?? []).filter((s) => s.suivi && !s.absent);
  const nomDe = (id: string): string => lue?.segments.find((s) => s.segmentId === id)?.nom ?? id;
  const max = lue?.segmentsMax ?? 20;
  /** Remplace (ou retire) le critère, sans toucher aux autres. */
  const ecrire = (e: SegmentsKlaviyoVises | undefined) =>
    onChange([...segments.filter((s) => s.key !== CLES_SEGMENT.segmentKlaviyo), ...(e === undefined ? [] : [filtreSegment(CLES_SEGMENT.segmentKlaviyo, e)])]);
  const ajouter = (id: string) => {
    const liste = posee?.segments ?? [];
    if (liste.includes(id) || liste.length >= max) return;
    ecrire({ segments: [...liste, id], mode: posee?.mode ?? 'toutes' });
  };
  const retirer = (id: string) => {
    if (!posee) return;
    const liste = posee.segments.filter((x) => x !== id);
    ecrire(liste.length === 0 ? undefined : { ...posee, segments: liste });
  };

  /** La copie explicite : l'étiquette Messaging Me nommée, posée maintenant sur les fiches de ce segment. */
  const copier = async (): Promise<void> => {
    if (!copie) return;
    const nom = copie.nom.trim();
    if (nom === '' || nom.length > ETIQUETTE_MAX) return;
    setCopie({ ...copie, enCours: true, erreur: null });
    try {
      const { affected } = await bulkContactAction(
        tenantId,
        { filters: { fieldFilters: [filtreSegment(CLES_SEGMENT.segmentKlaviyo, { segments: [copie.segment.segmentId], mode: 'toutes' })] } },
        { type: 'add_tag', tags: [nom] },
      );
      setCopie(null);
      setCopiee(t(
        `Étiquette Messaging Me « ${nom} » posée sur ${affected} contact${affected > 1 ? 's' : ''}. Elle ne suivra pas le segment Klaviyo ensuite.`,
        `Messaging Me tag “${nom}” added to ${affected} contact${affected === 1 ? '' : 's'}. It will not follow the Klaviyo segment afterwards.`,
      ));
    } catch (e: unknown) {
      setCopie({ ...copie, enCours: false, erreur: e instanceof Error ? e.message : t('Copie impossible', 'Unable to copy') });
    }
  };
  const nomValide = copie !== null && copie.nom.trim() !== '' && copie.nom.trim().length <= ETIQUETTE_MAX;
  const contacts = (n: number): string => (n === 1 ? t('1 contact', '1 contact') : t(`${n} contacts`, `${n} contacts`));

  return (
    <details
      open={ouvert}
      onToggle={(e) => setOuvert(e.currentTarget.open)}
      className="group/klaviyo rounded-controle border border-ink-200"
      data-testid="filtres-klaviyo"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs text-ink-500 [&::-webkit-details-marker]:hidden" data-testid="filtres-klaviyo-titre">
        <span className="flex-1">Klaviyo</span>
        <Icone nom="deplier" taille="petite" className="text-ink-400 transition-transform duration-150 group-open/klaviyo:rotate-180" />
      </summary>
      <div className="flex flex-col gap-2 border-t border-ink-100 px-3 py-3">
        <span className="text-xs text-ink-500">
          {t(
            'Les segments construits dans Klaviyo, suivis depuis Tools > Intégrations > Klaviyo.',
            'The segments built in Klaviyo, followed from Tools > Integrations > Klaviyo.',
          )}
        </span>
        {aCritere && !posee && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-ink-700" data-testid="filtre-segment-klaviyo-illisible">
            <span>{t('Un critère Klaviyo illisible est posé.', 'An unreadable Klaviyo criterion is set.')}</span>
            <button type="button" className="text-xs text-brand-700 hover:underline" data-testid="filtre-segment-klaviyo-illisible-retirer" onClick={() => ecrire(undefined)}>
              {t('Retirer', 'Remove')}
            </button>
          </div>
        )}
        {posee && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-ink-700" data-testid="filtre-segment-klaviyo">
            <span className="min-w-40">{t('Est dans le segment Klaviyo', 'Is in the Klaviyo segment')}</span>
            {posee.segments.map((id) => (
              <span key={id} className="inline-flex items-center gap-1 rounded-controle bg-ink-100 px-2 py-0.5 text-xs" data-testid="filtre-segment-klaviyo-puce">
                {nomDe(id)}
                <button type="button" aria-label={t(`Retirer ${nomDe(id)}`, `Remove ${nomDe(id)}`)} className="text-ink-500 hover:text-ink-900" data-testid="filtre-segment-klaviyo-retirer" onClick={() => retirer(id)}>×</button>
              </span>
            ))}
            {posee.segments.length > 1 && (
              <select
                value={posee.mode} onChange={(e) => ecrire({ ...posee, mode: e.target.value === 'une' ? 'une' : 'toutes' })}
                className={`${inputClsAuto} w-auto`} data-testid="filtre-segment-klaviyo-mode"
                aria-label={t('Dans tous les segments choisis, ou dans l’un d’eux', 'In all the chosen segments, or in any of them')}
              >
                <option value="toutes">{t('tous', 'all of them')}</option>
                <option value="une">{t('l’un d’eux', 'any of them')}</option>
              </select>
            )}
          </div>
        )}
        {vue === null && (
          <p className="text-xs text-danger" data-testid="filtre-segments-klaviyo-indisponible">
            {t('La liste des segments Klaviyo n’a pas pu être lue.', 'The list of Klaviyo segments could not be read.')}
          </p>
        )}
        {lue?.branchee === true && suivis.length === 0 && (
          <p className="text-xs text-ink-500" data-testid="filtre-segments-klaviyo-aucun">
            {t('Aucun segment suivi : choisissez ceux à suivre dans ', 'No segment followed: choose the ones to follow in ')}
            <Link href="/integrations#integration-klaviyo" className="text-brand-600 hover:underline">{t('Tools > Intégrations > Klaviyo', 'Tools > Integrations > Klaviyo')}</Link>.
          </p>
        )}
        {lue?.synchro.enCours && (
          <p className="text-xs text-ink-500" data-testid="filtre-segments-klaviyo-en-cours">
            {t('Lecture des segments en cours : la liste se complète dans un instant.', 'Reading the segments: the list fills in shortly.')}
          </p>
        )}
        {suivis.length > 0 && (
          <ul className="divide-y divide-ink-100 rounded-controle border border-ink-100 text-sm" data-testid="filtre-segments-klaviyo-resultats">
            {suivis.map((s) => (
              <li key={s.segmentId} className="flex flex-wrap items-center gap-2 px-2 py-1.5" data-testid="filtre-segments-klaviyo-resultat">
                <span className="min-w-0 flex-1 text-ink-700">
                  {s.nom}
                  <span className="text-xs text-ink-400">
                    {s.luLe
                      ? ` · ${contacts(s.fiches)} · ${t(`lu le ${formatDate(s.luLe, locale)}`, `read on ${formatDate(s.luLe, locale)}`)}${s.partiel ? t(', lecture en cours ou inachevée', ', reading running or unfinished') : ''}`
                      : ` · ${t('pas encore lu', 'not read yet')}`}
                  </span>
                </span>
                {s.luLe && (
                  <>
                    <button type="button" className="text-xs text-brand-700 hover:underline" data-testid="segment-klaviyo-cibler" onClick={() => ajouter(s.segmentId)}>
                      {t('Cibler', 'Target')}
                    </button>
                    <button
                      type="button" className="text-xs text-ink-600 hover:underline" data-testid="segment-klaviyo-copier"
                      onClick={() => { setCopiee(null); setCopie({ segment: s, nom: s.nom.slice(0, ETIQUETTE_MAX), enCours: false, erreur: null }); }}
                    >
                      {t('Copier en étiquette Messaging Me', 'Copy as a Messaging Me tag')}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {copie && (
          <div className="flex flex-col gap-1 rounded-controle border border-ink-200 p-2" data-testid="segment-klaviyo-copie">
            <p className="text-xs text-ink-700">
              {t(
                `Poser maintenant une étiquette Messaging Me sur les contacts du segment Klaviyo « ${copie.segment.nom} ». Une copie à cet instant : elle ne suivra pas Klaviyo ensuite, et elle ne donne aucun consentement.`,
                `Add now a Messaging Me tag to the contacts of the Klaviyo segment “${copie.segment.nom}”. A copy at this moment: it will not follow Klaviyo afterwards, and it gives no consent.`,
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={copie.nom} onChange={(e) => setCopie({ ...copie, nom: e.target.value })} maxLength={ETIQUETTE_MAX}
                className={`${inputClsAuto} w-48`} data-testid="segment-klaviyo-copie-nom" aria-label={t('Nom de l’étiquette Messaging Me', 'Messaging Me tag name')}
              />
              <button
                type="button" disabled={!nomValide || copie.enCours} onClick={() => void copier()}
                className="rounded-controle bg-brand-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-50" data-testid="segment-klaviyo-copie-valider"
              >
                {t('Copier', 'Copy')}
              </button>
              <button type="button" className="text-xs text-ink-500 hover:underline" onClick={() => setCopie(null)} data-testid="segment-klaviyo-copie-annuler">
                {t('Annuler', 'Cancel')}
              </button>
            </div>
            {copie.erreur && <p role="alert" className="text-xs text-danger" data-testid="segment-klaviyo-copie-erreur">{copie.erreur}</p>}
          </div>
        )}
        {copiee && <p role="status" className="text-xs text-ink-700" data-testid="segment-klaviyo-copiee">{copiee}</p>}
      </div>
    </details>
  );
}

/** Le critère de segment Klaviyo posé, ou `undefined` (absent ou illisible). */
function segmentsDe(v: unknown): SegmentsKlaviyoVises | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const e = v as Partial<SegmentsKlaviyoVises>;
  return Array.isArray(e.segments) && e.segments.length > 0 && e.segments.every((x) => typeof x === 'string')
    ? { segments: e.segments, mode: e.mode === 'une' ? 'une' : 'toutes' } : undefined;
}
