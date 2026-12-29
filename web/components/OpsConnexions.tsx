'use client';

import { useEffect, useState } from 'react';
import { getOpsParcours, getOpsFrise } from '@/lib/api/compte';
import { ApiError } from '@/lib/http';
import { useT, useLocale } from '@/lib/i18n';
import type { Locale } from '@/lib/locale';
import { Squelette } from '@/components/Squelette';
import { MbaNotice } from '@/components/MbaNotice';
import { ChoixDesEspaces, MarqueAMoi } from '@/components/OpsMesEspaces';
import { garderEspace, type ChoixEspaces, type MesEspaces } from '@/lib/ops-filtre';
import { ACTIONS_JOURNAL } from '@/lib/partage/actions-journal';
import {
  finsDeFenetre, JOURS_PARCOURS, NE_D_UN_OUTIL, OUTIL_AUTORISE,
  type EspaceParcours, type EtapeParcours, type FinDeFenetre, type JoursParcours, type Passage,
} from '@/lib/partage/parcours-connexion';

/**
 * L'ONGLET « CONNEXIONS » DE `/ops` (lot 2 du plan `docs/superpowers/plans/2026-12-15-parcours-connexion-disseque.md`) :
 * qui connecte son numéro, par où, et où il bute. La liste met en tête les espaces pas encore connectés, ceux nés d'un outil
 * d'IA compris, même sans numéro commencé (2026-12-24) ; un clic ouvre la frise de l'espace, étape par étape. Sa propre
 * route, comme « Activation » ; un 404 dit que l'API ne l'a pas encore.
 */
export function OpsConnexions({ jeton, miens, onPerdue }: { jeton: string; miens: MesEspaces; onPerdue: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const [jours, setJours] = useState<JoursParcours>(7);
  const [vue, setVue] = useState<{ espaces: EspaceParcours[]; tronquee: boolean } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [choix, setChoix] = useState<ChoixEspaces>('tous');
  const affiches = (vue?.espaces ?? []).filter((e) => garderEspace(choix, miens, e.tenantId));

  useEffect(() => {
    let vivant = true;
    setVue(null);
    setErreur(null);
    getOpsParcours(jeton, jours)
      .then((v) => { if (vivant) setVue(v); })
      .catch((e: unknown) => {
        if (!vivant) return;
        if (e instanceof ApiError && e.status === 401) { onPerdue(); return; }
        setErreur(e instanceof ApiError && e.status === 404
          ? t('La vue « Connexions » n’est pas encore disponible sur cette version de l’API.', 'The Connections view is not available on this API version yet.')
          : `${t('Connexions illisibles', 'Connections unreadable')}${e instanceof Error && e.message ? ` : ${e.message}` : ''}`);
      });
    return () => { vivant = false; };
  }, [jeton, jours, onPerdue, t]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 text-sm text-ink-700">
        <label className="flex items-center gap-2">
          {t('Parcours qui ont bougé depuis', 'Journeys that moved in the last')}
          <select
            className="rounded-controle border border-ink-200 bg-white px-2 py-1 text-sm"
            value={jours}
            onChange={(e) => setJours(Number(e.target.value) as JoursParcours)}
            data-testid="ops-connexions-jours"
          >
            {JOURS_PARCOURS.map((j) => <option key={j} value={j}>{j === 1 ? t('1 jour', '1 day') : t(`${j} jours`, `${j} days`)}</option>)}
          </select>
        </label>
        <ChoixDesEspaces miens={miens} choix={choix} onChoix={setChoix} />
      </div>

      {erreur && <MbaNotice kind="error" testid="ops-connexions-erreur">{erreur}</MbaNotice>}
      {!erreur && !vue && <Squelette forme="carte" />}
      {!erreur && vue && (
        <>
          {vue.tronquee && (
            <MbaNotice kind="warning" testid="ops-connexions-tronquee">
              {t('Trop d’espaces dans la fenêtre : seuls les plus récents sont montrés.', 'Too many workspaces in the window: only the most recent are shown.')}
            </MbaNotice>
          )}
          <div className="overflow-x-auto rounded-carte border border-ink-200 bg-white">
            <table className="w-full min-w-[860px] text-sm" data-testid="ops-connexions-table">
              <thead>
                <tr className="border-b border-ink-100 text-left text-xs text-ink-500">
                  <th className="px-4 py-3 font-medium">{t('Espace', 'Workspace')}</th>
                  <th className="px-3 py-3 font-medium">{t('Par où', 'Through')}</th>
                  <th className="px-3 py-3 font-medium">{t('Dernière étape', 'Last step')}</th>
                  <th className="px-3 py-3 text-center font-medium">{t('Échecs', 'Failures')}</th>
                  <th className="px-3 py-3 font-medium">{t('Connecté', 'Connected')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {affiches.length === 0 && (
                  <tr><td colSpan={5} className="px-4 py-6 text-center text-xs text-ink-500">
                    {vue.espaces.length === 0
                      ? t('Aucun parcours dans cette fenêtre.', 'No journey in this window.')
                      : t('Aucun parcours avec ce choix.', 'No journey with this choice.')}
                  </td></tr>
                )}
                {affiches.map((e) => (
                  <LigneEspace key={e.tenantId} e={e} miens={miens} locale={locale} ouvert={ouvert === e.tenantId}
                    onBasculer={() => setOuvert(ouvert === e.tenantId ? null : e.tenantId)} jeton={jeton} onPerdue={onPerdue} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function LigneEspace({ e, miens, locale, ouvert, onBasculer, jeton, onPerdue }: {
  e: EspaceParcours; miens: MesEspaces; locale: Locale; ouvert: boolean; onBasculer: () => void; jeton: string; onPerdue: () => void;
}) {
  const t = useT();
  return (
    <>
      <tr data-testid={`ops-connexions-ligne-${e.tenantId}`} className="cursor-pointer hover:bg-surface-subtle" onClick={onBasculer}>
        <td className="px-4 py-3">
          <div className="font-medium text-ink-900">{e.nom}<MarqueAMoi miens={miens} id={e.tenantId} /></div>
          <div className="text-xs text-ink-500">{t(`depuis le ${heure(e.debutLe, locale)}`, `since ${heure(e.debutLe, locale)}`)}</div>
          {e.outil && (
            <div className="text-xs text-ink-500" data-testid="ops-connexions-outil">
              {e.outil.nom
                ? t(`venu par ${e.outil.nom}`, `came through ${e.outil.nom}`)
                : t('venu par un outil d’IA, sans l’autoriser', 'came through an AI tool, without authorizing it')}
            </div>
          )}
        </td>
        <td className="px-3 py-3 text-xs text-ink-700">{e.passages.map((p) => libellePassage(p, t)).join(', ')}</td>
        <td className="px-3 py-3 text-xs">
          <div className="text-ink-900">{e.derniere === NE_D_UN_OUTIL ? t('Numéro pas commencé', 'Number not started') : libelleEtape(e.derniere, t)}</div>
          <div className="text-ink-500">{heure(e.dernierLe, locale)}</div>
        </td>
        <td className={`px-3 py-3 text-center text-xs tabular-nums ${e.echecs > 0 ? 'font-semibold text-danger-700' : 'text-ink-500'}`}>{e.echecs}</td>
        <td className="px-3 py-3 text-xs" data-testid="ops-connexions-connecte">
          {e.connecteLe ? <span className={e.numeroParti ? 'text-ink-500' : 'text-ink-900'}>{heure(e.connecteLe, locale)}</span> : <span className="text-alerte-700">{t('pas encore', 'not yet')}</span>}
          {e.numeroParti && (
            <div className="font-semibold text-danger-700" data-testid="ops-connexions-parti">
              {e.numeroParti.le
                ? t(`déconnecté le ${heure(e.numeroParti.le, locale)}`, `disconnected ${heure(e.numeroParti.le, locale)}`)
                : t('n’a plus de numéro', 'no number any more')}
            </div>
          )}
        </td>
      </tr>
      {ouvert && (
        <tr><td colSpan={5} className="bg-surface-subtle px-4 py-3"><Frise tenantId={e.tenantId} jeton={jeton} onPerdue={onPerdue} locale={locale} /></td></tr>
      )}
    </>
  );
}

function Frise({ tenantId, jeton, onPerdue, locale }: { tenantId: string; jeton: string; onPerdue: () => void; locale: Locale }) {
  const t = useT();
  const [frise, setFrise] = useState<{ etapes: EtapeParcours[]; tronquee: boolean } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => {
    let vivant = true;
    getOpsFrise(jeton, tenantId)
      .then((f) => { if (vivant) setFrise(f); })
      .catch((e: unknown) => {
        if (!vivant) return;
        if (e instanceof ApiError && e.status === 401) { onPerdue(); return; }
        setErreur(`${t('Parcours illisible', 'Journey unreadable')}${e instanceof Error && e.message ? ` : ${e.message}` : ''}`);
      });
    return () => { vivant = false; };
  }, [jeton, tenantId, onPerdue, t]);
  if (erreur) return <MbaNotice kind="error" testid="ops-frise-erreur">{erreur}</MbaNotice>;
  if (!frise) return <Squelette forme="carte" />;
  const fins = finsDeFenetre(frise.etapes);
  return (
    <ol className="space-y-1 text-xs" data-testid={`ops-frise-${tenantId}`}>
      {frise.tronquee && <li className="text-ink-500">{t('… les étapes plus anciennes sont coupées.', '… older steps are cut.')}</li>}
      {frise.etapes.map((s, i) => (
        <li key={`${s.at}-${i}`} className="flex flex-wrap gap-x-3" data-testid="ops-frise-etape">
          <span className="w-36 shrink-0 tabular-nums text-ink-500">{heure(s.at, locale)}</span>
          <span className="w-28 shrink-0 text-ink-500">{libellePassage(s.passage, t)}</span>
          <span className="font-medium text-ink-900">
            {libelleEtape(s.action, t)}
            {s.repetitions ? ` × ${s.repetitions} ${t(`jusqu’à ${heure(s.jusqua ?? s.at, locale)}`, `until ${heure(s.jusqua ?? s.at, locale)}`)}` : ''}
          </span>
          {detailLisible(s) && <span className="font-mono text-ink-500">{detailLisible(s)}</span>}
          {s.appareil && <span className="text-ink-500" data-testid="ops-frise-appareil">{s.appareil}</span>}
          {fins[i] !== undefined && <FinFenetre fin={fins[i]!} />}
          {s.sansReponse && (
            <span className="font-semibold text-danger-700" data-testid="ops-frise-sans-reponse">
              {t('restée sans réponse', 'left without an answer')}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** La durée d'une fenêtre de Meta à sa fin, et ce qui l'a finie quand ce n'est pas le client. */
function FinFenetre({ fin }: { fin: FinDeFenetre }) {
  const t = useT();
  return (
    <span className="text-ink-500" data-testid="ops-frise-fin">
      {fin === 'ancien_onglet'
        ? t('un ancien onglet qui se ferme, pas un nouvel essai', 'an old tab closing, not a new attempt')
        : fin.coupee
          ? <strong className="font-semibold text-danger-700">{t('coupée par Meta au bout d’une heure', 'cut by Meta after an hour')}</strong>
          : t(`au bout de ${fin.minutes} min`, `after ${fin.minutes} min`)}
    </span>
  );
}

/**
 * Le détail utile d'une étape, en une ligne : ses clés simples, sans les marques techniques du journal. Sur une ligne de
 * Claude, `ecran` est l'adresse de l'écran de la console que l'outil désigne, du bruit (essai 383) ; sur une fenêtre de
 * Meta fermée avant la fin, c'est l'écran de Meta où le client s'est arrêté, et il reste.
 */
function detailLisible(s: Pick<EtapeParcours, 'action' | 'detail'>): string {
  const masquees = s.action.startsWith('mcp.') ? ['via', 'par', 'acces', 'autorisation', 'ecran'] : ['via', 'par', 'acces', 'autorisation'];
  return Object.entries(s.detail)
    .filter(([k, v]) => !masquees.includes(k) && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'))
    .map(([k, v]) => `${k}=${String(v)}`)
    .join(' ');
}

const OUTILS: Record<string, [string, string]> = {
  'mcp.start_whatsapp_connection': ['L’outil d’IA donne le lien de connexion', 'The AI tool gives the connection link'],
  'mcp.watch_whatsapp_connection': ['L’outil d’IA attend la connexion', 'The AI tool waits for the connection'],
  'mcp.request_number_code': ['L’outil d’IA demande le code du numéro', 'The AI tool requests the number code'],
  'mcp.activate_number': ['L’outil d’IA active le numéro', 'The AI tool activates the number'],
  [NE_D_UN_OUTIL]: ['Espace né d’un outil d’IA', 'Workspace born from an AI tool'],
  [OUTIL_AUTORISE]: ['Outil d’IA autorisé', 'AI tool authorized'],
};

function libelleEtape(action: string, t: (fr: string, en: string) => string): string {
  const l = OUTILS[action] ?? ACTIONS_JOURNAL[action];
  return l ? t(l[0], l[1]) : action;
}

function libellePassage(p: Passage, t: (fr: string, en: string) => string): string {
  switch (p) {
    case 'console': return t('console', 'console');
    case 'lien': return t('lien de l’IA', 'AI link');
    case 'claude': return t('outil d’IA (MCP)', 'AI tool (MCP)');
    case 'autre': return t('serveur', 'server');
  }
}

function heure(iso: string, locale: Locale): string {
  return new Date(iso).toLocaleString(locale === 'en' ? 'en-GB' : 'fr-FR', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Europe/Paris',
  });
}
