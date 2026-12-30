'use client';

import { useEffect, useState } from 'react';
import { getOpsAppels } from '@/lib/api/compte';
import { ApiError } from '@/lib/http';
import { useT, useLocale } from '@/lib/i18n';
import type { Locale } from '@/lib/locale';
import { Squelette } from '@/components/Squelette';
import { MbaNotice } from '@/components/MbaNotice';
import { nomOffreLue } from '@/lib/ops-offre';
import { JOURS_PLEINS_APPELS, aAtteintUnPlafond, moisAuPlafond, type LigneAppels, type VueAppels } from '@/lib/partage/appels';

/**
 * L'ONGLET « APPELS » DE `/ops` (demande de Julien du 2026-12-27, plan
 * `docs/superpowers/plans/2026-12-27-plafond-appels-jour.md`) : par espace, les appels à l'API et au MCP d'aujourd'hui, leur
 * moyenne par jour et leur pic sur une heure, à côté des plafonds que le limiteur lui applique. Les espaces qui ont atteint
 * un plafond sur la fenêtre ressortent. Sa propre route, lue à l'ouverture ; un 404 dit que l'API ne l'a pas encore (la
 * console part avant l'API).
 */
export function OpsAppels({ jeton, onPerdue }: { jeton: string; onPerdue: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const [vue, setVue] = useState<VueAppels | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    setVue(null);
    setErreur(null);
    getOpsAppels(jeton)
      .then((v) => { if (vivant) setVue(v); })
      .catch((e: unknown) => {
        if (!vivant) return;
        if (e instanceof ApiError && e.status === 401) { onPerdue(); return; }
        setErreur(e instanceof ApiError && e.status === 404
          ? t('La vue « Appels » n’est pas encore disponible sur cette version de l’API.', 'The Calls view is not available on this API version yet.')
          : `${t('Appels illisibles', 'Calls unreadable')}${e instanceof Error && e.message ? ` : ${e.message}` : ''}`);
      });
    return () => { vivant = false; };
  }, [jeton, onPerdue, t]);

  if (erreur) return <MbaNotice kind="error" testid="ops-appels-erreur">{erreur}</MbaNotice>;
  if (!vue) return <Squelette forme="carte" />;

  const auPlafond = vue.espaces.filter(aAtteintUnPlafond).length;
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-700" data-testid="ops-appels-fenetre">
        {t(
          `Appels à l’API, au MCP et aux webhooks entrants, par espace. Ceux qu’un webhook entrant d’une Entreprise reçoit comptent au jour, pas au pic par heure. La moyenne, le pic et les plafonds atteints portent sur les ${JOURS_PLEINS_APPELS} derniers jours pleins (du ${jour(vue.depuis, locale)} au ${jour(vue.jusqua, locale)}, heure de Paris) ; le pic et les plafonds atteints comptent aussi aujourd’hui.`,
          `API, MCP and incoming webhook calls, per workspace. Those an Enterprise incoming webhook receives count in the day, not in the hourly peak. The average, the peak and the limits reached cover the last ${JOURS_PLEINS_APPELS} full days (${jour(vue.depuis, locale)} to ${jour(vue.jusqua, locale)}, Paris time); the peak and the limits reached also count today.`,
        )}
      </p>

      {vue.suiviEteint && (
        <MbaNotice kind="warning" testid="ops-appels-eteint">
          {t(
            'Le levier d’urgence est tiré (API_PLAFOND_JOUR=0) : plus aucun appel ne se compte, les chiffres s’arrêtent là.',
            'The emergency switch is on (API_PLAFOND_JOUR=0): calls are no longer counted, the figures stop here.',
          )}
        </MbaNotice>
      )}
      {vue.plafondsDesLe && (
        <MbaNotice kind="warning" testid="ops-appels-date-des-plafonds">
          {t(
            `Les plafonds de la Free et du Solo s’appliquent à partir du ${jour(vue.plafondsDesLe, locale)}. D’ici là, ces formules gardent 500 appels par heure, sans plafond par jour.`,
            `The Free and Solo limits apply from ${jour(vue.plafondsDesLe, locale)}. Until then, these plans keep 500 calls an hour, with no daily limit.`,
          )}
        </MbaNotice>
      )}

      <div className="overflow-x-auto rounded-carte border border-ink-200 bg-white">
        <table className="w-full min-w-[1080px] text-sm" data-testid="ops-appels-table">
          <thead>
            <tr className="border-b border-ink-100 text-left text-xs text-ink-500">
              <th className="px-4 py-3 font-medium">{t('Espace', 'Workspace')}</th>
              <th className="px-3 py-3 text-right font-medium">{t('Aujourd’hui', 'Today')}</th>
              <th className="px-3 py-3 text-right font-medium">{t('Ce mois-ci', 'This month')}</th>
              <th className="px-3 py-3 text-right font-medium">{t('Moyenne par jour', 'Daily average')}</th>
              <th className="px-3 py-3 text-right font-medium">{t('Pic sur une heure', 'Hourly peak')}</th>
              <th className="px-3 py-3 font-medium">{t('Plafonds', 'Limits')}</th>
              <th className="px-3 py-3 font-medium">{t('Plafonds atteints', 'Limits reached')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {vue.espaces.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-xs text-ink-500" data-testid="ops-appels-vide">
                {t(
                  'Aucun appel compté sur cette fenêtre. Les chiffres s’accumulent depuis le déploiement du suivi.',
                  'No call counted in this window. The figures build up from the day tracking was deployed.',
                )}
              </td></tr>
            )}
            {vue.espaces.map((l) => <Ligne key={l.code} l={l} />)}
          </tbody>
        </table>
      </div>

      {vue.espaces.length > 0 && (
        <p className="text-xs text-ink-500" data-testid="ops-appels-bilan">
          {t(
            `${vue.espaces.length} espace(s), dont ${auPlafond} ont atteint un plafond. Le compte d’un jour continue de monter sur les appels que son plafond refuse ; celui d’une heure s’arrête à son plafond.`,
            `${vue.espaces.length} workspace(s), ${auPlafond} of which reached a limit. A day’s count keeps rising on the calls its limit refuses; an hour’s count stops at its limit.`,
          )}
        </p>
      )}
    </div>
  );
}

function Ligne({ l }: { l: LigneAppels }) {
  const t = useT();
  const { locale } = useLocale();
  const atteint = aAtteintUnPlafond(l);
  return (
    <tr className={atteint ? 'bg-alerte-50' : undefined} data-testid={`ops-appels-ligne-${l.code}`} data-au-plafond={atteint ? 'oui' : 'non'}>
      <td className="px-4 py-3">
        <div className="font-medium text-ink-900">{l.nom}</div>
        <div className="text-xs text-ink-500">{l.code} · {nomOffreLue(l.offre, t)}</div>
      </td>
      <td className="px-3 py-3 text-right tabular-nums text-ink-900">{nombre(l.aujourdhui, locale)}</td>
      <td className="px-3 py-3 text-right tabular-nums text-ink-900" data-testid={`ops-appels-mois-${l.code}`}>
        {l.ceMois == null ? <span className="text-xs text-ink-500">{t('sans plafond', 'no limit')}</span> : nombre(l.ceMois, locale)}
      </td>
      <td className="px-3 py-3 text-right tabular-nums text-ink-900">
        {l.moyenneJour === null ? <span className="text-xs text-ink-500">{t('pas encore de jour plein', 'no full day yet')}</span> : (
          <>
            <span className="font-semibold">{nombre(l.moyenneJour, locale)}</span>
            {l.joursComptes < JOURS_PLEINS_APPELS && <span className="text-xs text-ink-500"> · {t(`sur ${l.joursComptes} j`, `over ${l.joursComptes} d`)}</span>}
          </>
        )}
      </td>
      <td className="px-3 py-3 text-right tabular-nums text-ink-900">
        <span className="font-semibold">{nombre(l.picHeure, locale)}</span>
        {l.picHeureLe && <div className="text-xs text-ink-500">{heure(l.picHeureLe, locale)}</div>}
      </td>
      <td className="px-3 py-3 text-xs text-ink-700">
        <div>{l.plafondHeure === null ? t('aucun par heure', 'none per hour') : t(`${nombre(l.plafondHeure, locale)} par heure`, `${nombre(l.plafondHeure, locale)} an hour`)}</div>
        <div>{l.plafondJour === null ? t('aucun par jour', 'none per day') : t(`${nombre(l.plafondJour, locale)} par jour`, `${nombre(l.plafondJour, locale)} a day`)}</div>
        {l.plafondMois != null && <div>{t(`${nombre(l.plafondMois, locale)} par mois`, `${nombre(l.plafondMois, locale)} a month`)}</div>}
      </td>
      <td className="px-3 py-3 text-xs">
        {atteint ? (
          <span className="font-semibold text-alerte-800" data-testid="ops-appels-atteint">
            {[
              moisAuPlafond(l) ? t('le mois', 'the month') : null,
              l.joursAuPlafond > 0 ? t(`${l.joursAuPlafond} jour(s)`, `${l.joursAuPlafond} day(s)`) : null,
              l.heuresAuPlafond > 0 ? t(`${l.heuresAuPlafond} heure(s)`, `${l.heuresAuPlafond} hour(s)`) : null,
            ].filter((x) => x !== null).join(' · ')}
          </span>
        ) : <span className="text-ink-500">{t('aucun', 'none')}</span>}
      </td>
    </tr>
  );
}

const langue = (locale: Locale): string => (locale === 'en' ? 'en-GB' : 'fr-FR');

function nombre(n: number, locale: Locale): string {
  return n.toLocaleString(langue(locale));
}

/** Un jour civil `AAAA-MM-JJ` : écrit à midi UTC, il ne change pas de jour selon le fuseau du poste. */
function jour(j: string, locale: Locale): string {
  return new Date(`${j}T12:00:00Z`).toLocaleDateString(langue(locale), { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** L'heure d'un pic, à l'heure de Paris : celle du jour civil que le plafond compte. */
function heure(iso: string, locale: Locale): string {
  return new Date(iso).toLocaleString(langue(locale), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
}
