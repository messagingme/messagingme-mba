'use client';

import { useEffect, useMemo, useState } from 'react';
import { getOpsActivation } from '@/lib/api/compte';
import { ApiError } from '@/lib/http';
import { useT, useLocale } from '@/lib/i18n';
import type { Locale } from '@/lib/locale';
import { Squelette } from '@/components/Squelette';
import { MbaNotice } from '@/components/MbaNotice';
import { Bouton } from '@/components/Bouton';
import { OpsFilEspace } from '@/components/OpsFilEspace';
import { OpsInscriptionsSansSuite } from '@/components/OpsInscriptionsSansSuite';
import { ChoixDesEspaces, MarqueAMoi } from '@/components/OpsMesEspaces';
import { inputClsAuto } from '@/lib/ui';
import { estAMoi, garderEspace, type ChoixEspaces, type MesEspaces } from '@/lib/ops-filtre';
import {
  CODE_FIL_RE, COHORTE_PAR_DEFAUT, COHORTES_JOURS, DOMAINE_INTERNE, ETAPES_ACTIVATION, LIMITE_ESPACES_ACTIVATION, bilanDesEssais, entonnoir,
  joursEntre, type CohorteJours, type EtatEssai, type LigneActivation, type VueActivation,
} from '@/lib/partage/activation';

/**
 * L'ONGLET « ACTIVATION » DE `/ops` (lot 0 du CSM virtuel, plan `docs/superpowers/plans/2026-12-04-csm-lot0-activation.md`) :
 * où les espaces s'arrêtent dans la mise en service, et combien d'essais Pro passent au payant. L'entonnoir et le bilan
 * se calculent sur les espaces affichés : à l'ouverture, ni les miens (`GET /ops/mes-espaces`) ni ceux de l'équipe (une
 * adresse `@messagingme.fr` parmi les membres actifs, jugée par le serveur, qui ne transmet pas les adresses). Sa propre route, relue à chaque changement de fenêtre ; un 404 dit que l'API ne l'a pas encore.
 */
export function OpsActivation({ jeton, miens, onPerdue }: { jeton: string; miens: MesEspaces; onPerdue: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const [jours, setJours] = useState<CohorteJours>(COHORTE_PAR_DEFAUT);
  const [vue, setVue] = useState<VueActivation | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [choix, setChoix] = useState<ChoixEspaces>('autres');
  const [masquerEquipe, setMasquerEquipe] = useState(true);
  const [essaisSeulement, setEssaisSeulement] = useState(false);
  /** Le fil ouvert (plan 2026-12-18) : par le champ ou par un clic sur le code d'une ligne. */
  const [filCode, setFilCode] = useState<string | null>(null);
  const [saisie, setSaisie] = useState('');

  useEffect(() => {
    let vivant = true;
    setVue(null);
    setErreur(null);
    getOpsActivation(jeton, jours)
      .then((v) => { if (vivant) setVue(v); })
      .catch((e: unknown) => {
        if (!vivant) return;
        if (e instanceof ApiError && e.status === 401) { onPerdue(); return; }
        setErreur(e instanceof ApiError && e.status === 404
          ? t('La vue « Activation » n’est pas encore disponible sur cette version de l’API.', 'The Activation view is not available on this API version yet.')
          : `${t('Activation illisible', 'Activation unreadable')}${e instanceof Error && e.message ? ` : ${e.message}` : ''}`);
      });
    return () => { vivant = false; };
  }, [jeton, jours, onPerdue, t]);

  const affiches = useMemo(() => (vue?.espaces ?? []).filter((l) =>
    garderEspace(choix, miens, l.id) && (!masquerEquipe || !l.notre || estAMoi(miens, l.id))
    && (!essaisSeulement || l.essai.etat !== 'aucun')), [vue, choix, miens, masquerEquipe, essaisSeulement]);
  const etapes = useMemo(() => entonnoir(affiches), [affiches]);
  const essais = useMemo(() => bilanDesEssais(affiches), [affiches]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 text-sm text-ink-700">
        <label className="flex items-center gap-2">
          {t('Espaces créés depuis', 'Workspaces created in the last')}
          <select
            className="rounded-controle border border-ink-200 bg-white px-2 py-1 text-sm"
            value={jours}
            onChange={(e) => setJours(Number(e.target.value) as CohorteJours)}
            data-testid="ops-activation-jours"
          >
            {COHORTES_JOURS.map((j) => <option key={j} value={j}>{t(`${j} jours`, `${j} days`)}</option>)}
          </select>
        </label>
        <ChoixDesEspaces miens={miens} choix={choix} onChoix={setChoix} />
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={masquerEquipe} onChange={(e) => setMasquerEquipe(e.target.checked)} data-testid="ops-activation-masquer" />
          {t(`Masquer ceux de l’équipe (une adresse ${DOMAINE_INTERNE})`, `Hide the team’s (an ${DOMAINE_INTERNE} address)`)}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={essaisSeulement} onChange={(e) => setEssaisSeulement(e.target.checked)} data-testid="ops-activation-essais-seulement" />
          {t('Seulement ceux qui ont pris la formule Pro', 'Only those who took Pro')}
        </label>
      </div>

      <form
        className="flex flex-wrap items-center gap-2 text-sm text-ink-700"
        onSubmit={(e) => { e.preventDefault(); const c = saisie.trim(); if (CODE_FIL_RE.test(c)) setFilCode(c.toLowerCase()); }}
      >
        <label className="flex items-center gap-2">
          {t('Fil d’un espace', 'Workspace thread')}
          <input
            className={inputClsAuto}
            value={saisie}
            onChange={(e) => setSaisie(e.target.value)}
            placeholder={t('code, ex. skhk0c', 'code, e.g. skhk0c')}
            data-testid="ops-fil-code"
          />
        </label>
        <Bouton type="submit" variante="secondaire" taille="petite" disabled={!CODE_FIL_RE.test(saisie.trim())} data-testid="ops-fil-ouvrir">
          {t('Voir le fil', 'Show thread')}
        </Bouton>
      </form>

      {filCode && <OpsFilEspace key={filCode} jeton={jeton} code={filCode} onPerdue={onPerdue} onFermer={() => setFilCode(null)} />}

      <OpsInscriptionsSansSuite jeton={jeton} />

      {erreur && <MbaNotice kind="error" testid="ops-activation-erreur">{erreur}</MbaNotice>}
      {!erreur && !vue && <Squelette forme="carte" />}
      {!erreur && vue && (
        <>
          {vue.tronquee && (
            <MbaNotice kind="warning" testid="ops-activation-tronquee">
              {t(
                `Plus de ${LIMITE_ESPACES_ACTIVATION} espaces dans la fenêtre : seuls les ${LIMITE_ESPACES_ACTIVATION} plus récents sont comptés.`,
                `More than ${LIMITE_ESPACES_ACTIVATION} workspaces in the window: only the ${LIMITE_ESPACES_ACTIVATION} most recent are counted.`,
              )}
            </MbaNotice>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-carte border border-ink-200 bg-white p-5" data-testid="ops-activation-entonnoir">
              <h3 className="text-sm font-semibold text-ink-900">{t('Jusqu’où vont les espaces', 'How far workspaces get')}</h3>
              <p className="mt-1 text-xs text-ink-500">
                {t(
                  'Chaque ligne compte les espaces qui ont atteint l’étape, quel que soit l’ordre. L’agent activé, l’automation allumée et le Live Chat ouvert sont datés de leur création. Un numéro déconnecté sort du compte : sa ligne est supprimée.',
                  'Each line counts the workspaces that reached the step, in any order. The activated agent, the enabled automation and the open Live Chat are dated by their creation. A disconnected number leaves the count: its row is deleted.',
                )}
              </p>
              <ul className="mt-3 space-y-2">
                {etapes.map((e) => {
                  const part = affiches.length === 0 ? 0 : e.nombre / affiches.length;
                  const libelle = e.cle === 'inscription' ? t('Inscription', 'Sign-up') : libelleEtape(e.cle, t);
                  return (
                    <li key={e.cle} data-testid={`ops-activation-etape-${e.cle}`}>
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="text-ink-700">{libelle}</span>
                        <span className="tabular-nums text-ink-900">
                          <span className="font-semibold">{e.nombre}</span>
                          <span className="text-ink-500"> · {pourcent(part, locale)}</span>
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-ink-100">
                        <div className="h-1.5 rounded-full bg-brand-500" style={{ width: `${Math.round(part * 100)}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="rounded-carte border border-ink-200 bg-white p-5" data-testid="ops-activation-essais">
              <h3 className="text-sm font-semibold text-ink-900">{t('Essais de la formule Pro', 'Pro trials')}</h3>
              <p className="mt-1 text-xs text-ink-500">
                {t(
                  'Le passage au payant se compte sur les essais tranchés : convertis sur convertis et perdus. Un impayé attend son issue.',
                  'Conversion counts settled trials only: converted over converted and lost. An unpaid trial awaits its outcome.',
                )}
              </p>
              <p className="mt-3 text-2xl font-semibold tabular-nums text-ink-900" data-testid="ops-activation-taux">
                {essais.taux === null ? t('aucun essai tranché', 'no settled trial') : pourcent(essais.taux, locale)}
              </p>
              <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                {(['en_cours', 'converti', 'impaye', 'perdu', 'paye_sans_essai'] as const).map((etat) => (
                  <li key={etat} className="flex justify-between" data-testid={`ops-activation-essais-${etat}`}>
                    <span className="text-ink-700">{libelleEssai(etat, t)}</span>
                    <span className="font-semibold tabular-nums text-ink-900">{essais.parEtat[etat]}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="overflow-x-auto rounded-carte border border-ink-200 bg-white">
            <table className="w-full min-w-[980px] text-sm" data-testid="ops-activation-table">
              <thead>
                <tr className="border-b border-ink-100 text-left text-xs text-ink-500">
                  <th className="px-4 py-3 font-medium">{t('Espace', 'Workspace')}</th>
                  <th className="px-3 py-3 font-medium">{t('Créé le', 'Created')}</th>
                  <th className="px-3 py-3 font-medium">{t('Essai Pro', 'Pro trial')}</th>
                  {ETAPES_ACTIVATION.map((e) => (
                    <th key={e.cle} className="px-2 py-3 text-center font-medium">{t(e.fr, e.en)}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {affiches.length === 0 && (
                  <tr><td colSpan={3 + ETAPES_ACTIVATION.length} className="px-4 py-6 text-center text-xs text-ink-500">
                    {vue.espaces.length === 0
                      ? t('Aucun espace dans cette fenêtre.', 'No workspace in this window.')
                      : t('Aucun espace avec ces choix.', 'No workspace with these choices.')}
                  </td></tr>
                )}
                {affiches.map((l) => <Ligne key={l.id} l={l} miens={miens} genereLe={vue.genereLe} onFil={setFilCode} />)}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Ligne({ l, miens, genereLe, onFil }: { l: LigneActivation; miens: MesEspaces; genereLe: string; onFil: (code: string) => void }) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <tr data-testid={`ops-activation-ligne-${l.id}`}>
      <td className="px-4 py-3">
        <div className="font-medium text-ink-900">{l.nom}<MarqueAMoi miens={miens} id={l.id} /></div>
        <div className="text-xs text-ink-500">
          <button type="button" className="text-brand-600 underline-offset-2 hover:underline" onClick={() => onFil(l.code)}
            title={t('Voir le fil de cet espace', 'Show this workspace’s thread')} data-testid="ops-activation-fil">{l.code}</button>
          {' · '}{nomOffre(l.offre, t)}{l.numeroStatut ? ` · ${l.numeroStatut}` : ''}</div>
        {l.provenance && <div className="text-xs text-ink-500" data-testid="ops-activation-provenance">{t('Venu de', 'From')} {l.provenance}</div>}
      </td>
      <td className="px-3 py-3 text-xs text-ink-700">
        <div>{date(l.creeLe, locale)}</div>
        <div className="text-ink-500">{t(`il y a ${joursEntre(l.creeLe, genereLe)} j`, `${joursEntre(l.creeLe, genereLe)} d ago`)}</div>
      </td>
      <td className="px-3 py-3 text-xs" data-testid="ops-activation-etat-essai">
        <div className="text-ink-900">{libelleEssai(l.essai.etat, t)}</div>
        {l.essai.finLe && (
          <div className="text-ink-500">{t(`fin le ${date(l.essai.finLe, locale)}`, `ends ${date(l.essai.finLe, locale)}`)}</div>
        )}
      </td>
      {ETAPES_ACTIVATION.map((e) => {
        const atteinte = l.etapes[e.cle];
        return (
          <td key={e.cle} className="px-2 py-3 text-center text-xs tabular-nums" data-testid={`ops-activation-${e.cle}`}
            title={atteinte ? date(atteinte, locale) : undefined}>
            {atteinte
              ? <span className="font-medium text-ink-900">{`J+${joursEntre(l.creeLe, atteinte)}`}</span>
              : <span className="text-ink-300">·</span>}
          </td>
        );
      })}
    </tr>
  );
}

function libelleEtape(cle: string, t: (fr: string, en: string) => string): string {
  const e = ETAPES_ACTIVATION.find((x) => x.cle === cle);
  return e ? t(e.fr, e.en) : cle;
}

function libelleEssai(etat: EtatEssai, t: (fr: string, en: string) => string): string {
  switch (etat) {
    case 'en_cours': return t('En cours', 'Running');
    case 'converti': return t('Converti', 'Converted');
    case 'impaye': return t('Impayé', 'Unpaid');
    case 'perdu': return t('Perdu', 'Lost');
    case 'paye_sans_essai': return t('Payé sans essai', 'Paid without trial');
    case 'aucun': return t('Aucun', 'None');
  }
}

function date(iso: string, locale: Locale): string {
  return new Date(iso).toLocaleDateString(locale === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function pourcent(part: number, locale: Locale): string {
  return part.toLocaleString(locale === 'en' ? 'en-GB' : 'fr-FR', { style: 'percent', maximumFractionDigits: 0 });
}

/** L'offre telle que `offre_de_l_espace` la rend : `base` est la Free. */
function nomOffre(o: string, t: (fr: string, en: string) => string): string {
  return o === 'base' ? t('Free', 'Free') : o === 'pro' ? t('Pro', 'Pro') : o === 'business' ? t('Business', 'Business')
    : o === 'entreprise' ? t('Entreprise', 'Enterprise') : o;
}
