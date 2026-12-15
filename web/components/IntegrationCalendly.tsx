'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useT } from '@/lib/i18n';
import { formatDate, hourMin } from '@/lib/day';
import { inputCls, inputClsAuto } from '@/lib/ui';
import { Bouton } from '@/components/Bouton';
import { useConfirmation } from '@/components/Confirmation';
import { HorsOffre } from '@/components/HorsOffre';
import { routeInconnue } from '@/lib/canaux-services';
import { useFermeture } from '@/lib/use-offre';
import {
  brancherCalendly, debrancherCalendly, lireCalendly, relireHistoriqueCalendly, type CompteCalendlyVue, type IntegrationCalendlyVue,
  type RelancesCalendlyVue,
} from '@/lib/api-calendly';
import { decisionLisible, etatARegarder } from '@/lib/relance-calendly';

/** « Relire l'historique » : les fenêtres proposées, en jours. Le serveur borne à un an. */
const FENETRES_RELECTURE = [30, 90, 180, 365] as const;

/**
 * LE VOLET « CALENDLY » DE TOOLS > INTÉGRATIONS (tâche 8 du plan `2026-12-04-integration-calendly.md` ; les routes :
 * `src/http/integration-calendly.ts`). Les rendez-vous que les contacts prennent sur Calendly remontent sur leur fiche
 * (RDV pris, date, conseiller) et déclenchent les automations « RDV pris », « déplacé », « annulé », et la relance de qui n'a
 * pas réservé, dont la carte montre les décisions sur sept jours (pilote Calendly du CSM, lot E).
 *
 * Pro et au-delà (fonction `console`, décision de Julien du 2026-12-04) : une autre offre voit « Inclus dans l'offre… ».
 * Plusieurs comptes par espace : le jeton d'un administrateur couvre toute l'organisation, sinon un jeton par conseiller.
 * 🔴 LE JETON NE REVIENT JAMAIS À L'ÉCRAN : le serveur ne le rend pas, et celui qu'on vient de coller est effacé du champ
 * dès le branchement. ⚠️ `autoComplete="new-password"`, pas `off` : Chrome ignore `off` sur un champ mot de passe.
 * Rien quand l'API est plus ancienne que l'écran (404 du routeur).
 */
export function IntegrationCalendly({ tenantId }: { tenantId: string }) {
  const t = useT();
  const ferme = useFermeture(tenantId, 'console');
  if (ferme === undefined) return <p className="text-sm text-ink-500">{t('Lecture…', 'Loading…')}</p>;
  if (ferme) return <HorsOffre fonction="console" vue={ferme} />;
  return <CalendlyOuvert tenantId={tenantId} />;
}

function CalendlyOuvert({ tenantId }: { tenantId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const confirmer = useConfirmation();
  const [vue, setVue] = useState<IntegrationCalendlyVue | null | 'absente' | 'erreur'>(null);
  const [jeton, setJeton] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<{ genre: 'ok' | 'erreur'; texte: string } | null>(null);

  const relire = useCallback(() => lireCalendly(tenantId)
    .then((v) => setVue(v))
    .catch((e: unknown) => setVue(routeInconnue(e) ? 'absente' : 'erreur')), [tenantId]);
  useEffect(() => { void relire(); }, [relire]);

  if (vue === 'absente') return null;
  const echec = (e: unknown, repli: string) => setMessage({ genre: 'erreur', texte: e instanceof Error ? e.message : repli });

  const geste = async (travail: () => Promise<void>): Promise<void> => {
    setEnCours(true);
    setMessage(null);
    try {
      await travail();
    } finally {
      setEnCours(false);
    }
  };

  const brancher = () => geste(async () => {
    try {
      setVue(await brancherCalendly(tenantId, jeton.trim()));
      setJeton('');
      setMessage({ genre: 'ok', texte: t(
        'Calendly est branché : les rendez-vous des trente derniers jours se relisent en arrière-plan, les suivants arrivent en direct.',
        'Calendly is connected: meetings from the last thirty days are read in the background, the next ones arrive live.',
      ) });
    } catch (e: unknown) {
      echec(e, t('Branchement impossible', 'Unable to connect'));
    }
  });

  const relireHistorique = (c: CompteCalendlyVue, jours: number) => geste(async () => {
    const depuis = new Date(Date.now() - jours * 86_400_000).toISOString().slice(0, 10);
    try {
      setVue(await relireHistoriqueCalendly(tenantId, c.compteId, depuis));
      setMessage({ genre: 'ok', texte: t(
        `Les rendez-vous de « ${c.nom} » depuis le ${formatDate(depuis, locale)} se relisent en arrière-plan (quelques minutes).`,
        `Meetings of "${c.nom}" since ${formatDate(depuis, locale)} are read in the background (a few minutes).`,
      ) });
    } catch (e: unknown) {
      echec(e, t('Relecture impossible', 'Unable to read again'));
    }
  });

  const debrancher = async (c: CompteCalendlyVue) => {
    if (!(await confirmer({ titre: t('Débrancher Calendly', 'Disconnect Calendly'), message: t(
      `Débrancher « ${c.nom} » ? Ses nouveaux rendez-vous ne remonteront plus dans cet espace. Les fiches gardent ce qu’elles ont reçu.`,
      `Disconnect "${c.nom}"? Its new meetings will no longer reach this workspace. Contacts keep what they already received.`,
    ), confirmer: t('Débrancher', 'Disconnect') }))) return;
    await geste(async () => {
      try {
        setVue(await debrancherCalendly(tenantId, c.compteId));
      } catch (e: unknown) {
        echec(e, t('Débranchement impossible', 'Unable to disconnect'));
      }
    });
  };

  const v = vue !== null && vue !== 'erreur' ? vue : null;
  const corps = (() => {
    if (vue === null) return <p className="text-sm text-ink-500">{t('Lecture…', 'Loading…')}</p>;
    if (v === null) return <p className="text-sm text-ink-500">{t('État inconnu : la lecture a échoué.', 'Unknown state: the read failed.')}</p>;
    if (!v.disponible) {
      return (
        <p className="text-sm text-ink-500" data-testid="calendly-indisponible">
          {t('Le branchement de Calendly n’est pas disponible sur cette instance.', 'Connecting Calendly is not available on this instance.')}
        </p>
      );
    }
    return (
      <div className="space-y-4">
        {v.comptes.length > 0 && (
          <ul className="space-y-2" data-testid="calendly-comptes">
            {v.comptes.map((c) => (
              <CompteCalendly key={c.compteId} compte={c} enCours={enCours} onRelire={(j) => void relireHistorique(c, j)} onDebrancher={() => void debrancher(c)} />
            ))}
          </ul>
        )}
        {v.relances && <RelancesCalendly relances={v.relances} />}
        <div className="space-y-3" data-testid="calendly-jeton-formulaire">
          <label className="block text-sm text-ink-900">
            {v.comptes.length > 0 ? t('Brancher un autre compte : son jeton personnel', 'Connect another account: its personal token') : t('Jeton personnel Calendly', 'Calendly personal token')}
            <input
              type="password" autoComplete="new-password" placeholder="eyJ…" value={jeton} disabled={enCours}
              onChange={(e) => setJeton(e.target.value)} data-testid="calendly-jeton" className={`${inputCls} mt-1`}
            />
            <span className="mt-1 block text-xs text-ink-500">
              {t(
                'Dans Calendly : menu du profil > Developer > Personal access tokens > Create personal access token, avec users:read, organizations:read, webhooks:write et scheduled_events:read cochés. Le jeton d’un administrateur couvre tous les conseillers de l’organisation ; sinon, un jeton par conseiller.',
                'In Calendly: profile menu > Developer > Personal access tokens > Create personal access token, with users:read, organizations:read, webhooks:write and scheduled_events:read ticked. An administrator’s token covers every member of the organization; otherwise, one token per member.',
              )}
            </span>
          </label>
          <Bouton type="button" taille="petite" disabled={enCours || jeton.trim() === ''} onClick={() => void brancher()} data-testid="calendly-brancher">
            {t('Brancher Calendly', 'Connect Calendly')}
          </Bouton>
        </div>
      </div>
    );
  })();

  return (
    <div className="space-y-4" data-testid="integration-calendly">
      <p className="text-sm text-ink-700">
        {t(
          'Les rendez-vous que vos contacts prennent sur Calendly remontent sur leur fiche (RDV pris, date, conseiller) et déclenchent vos automations : RDV pris, déplacé, annulé, et la relance de qui n’a pas réservé après une invitation. Le lien Calendly doit partir dans un bouton de lien de Messaging Me (message ou modèle) : il y reçoit de quoi reconnaître le contact.',
          'Meetings your contacts book on Calendly reach their contact record (meeting booked, date, host) and start your automations: meeting booked, rescheduled, canceled, and the follow-up of whoever has not booked after an invitation. The Calendly link must go out in a Messaging Me link button (message or template): it gets what identifies the contact there.',
        )}
      </p>
      {corps}
      {message && (
        <p className={`text-sm ${message.genre === 'ok' ? 'text-ink-700' : 'text-danger'}`} data-testid="calendly-message">{message.texte}</p>
      )}
      <a
        href={t('https://app.messagingme.fr/aide/brancher-calendly/', 'https://app.messagingme.fr/en/help/connect-calendly/')}
        target="_blank" rel="noopener noreferrer" data-testid="calendly-guide"
        className="inline-block text-sm font-medium text-brand-600 hover:underline"
      >
        {t('Le guide pas à pas', 'The step-by-step guide')}
      </a>
    </div>
  );
}

/** Un compte branché : sa portée, son état, « Relire l'historique » et « Débrancher ». */
function CompteCalendly({ compte: c, enCours, onRelire, onDebrancher }: {
  compte: CompteCalendlyVue; enCours: boolean; onRelire: (jours: number) => void; onDebrancher: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [jours, setJours] = useState<number>(FENETRES_RELECTURE[0]);
  const date = (iso: string): string => `${formatDate(iso, locale)} ${hourMin(iso, locale)}`;
  const etat = (() => {
    if (c.jetonRefuse) {
      return (
        <p className="rounded-controle border border-danger-500 px-3 py-2 text-sm text-danger" data-testid="calendly-jeton-refuse">
          {t(
            'Calendly refuse ce jeton (révoqué, ou sans les droits) : collez ci-dessous un jeton neuf du même compte, les rendez-vous des trente derniers jours seront relus.',
            'Calendly rejects this token (revoked, or missing scopes): paste a new token of the same account below, meetings from the last thirty days will be read again.',
          )}
        </p>
      );
    }
    if (c.abonnementEtat !== 'actif') {
      return (
        <p className="text-sm text-ink-500" data-testid="calendly-abonnement-retabli">
          {t(
            'L’abonnement aux réservations se rétablit : il est recréé dans le quart d’heure, et ce qui a manqué est relu.',
            'The booking subscription is being restored: it is recreated within fifteen minutes, and what was missed is read again.',
          )}
        </p>
      );
    }
    return (
      <p className="text-sm text-ink-700" data-testid="calendly-etat">
        {c.derniereReceptionLe
          ? t(`Dernière réservation reçue le ${date(c.derniereReceptionLe)}`, `Last booking received on ${date(c.derniereReceptionLe)}`)
          : t('Branché : en attente de la première réservation', 'Connected: waiting for the first booking')}
        {` · ${t(`${c.rdvSeptJours} rendez-vous rangés sur sept jours`, `${c.rdvSeptJours} meetings recorded over seven days`)}`}
      </p>
    );
  })();

  return (
    <li className="space-y-2 rounded-controle border border-ink-200 p-3" data-testid="calendly-compte">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink-900">{c.nom}</p>
          <p className="text-xs text-ink-500">
            {c.portee === 'organization'
              ? t('Toute l’organisation, tous ses conseillers', 'The whole organization, all its members')
              : t('Un conseiller', 'One member')}
            {c.brancheLe ? ` · ${t(`branché le ${formatDate(c.brancheLe, locale)}`, `connected on ${formatDate(c.brancheLe, locale)}`)}` : ''}
          </p>
        </div>
        <Bouton type="button" taille="petite" variante="secondaire" disabled={enCours} onClick={onDebrancher} data-testid="calendly-debrancher">
          {t('Débrancher', 'Disconnect')}
        </Bouton>
      </div>
      {etat}
      {c.ignores > 0 && (
        <p className="text-xs text-ink-500" data-testid="calendly-ignores">
          {t(
            `${c.ignores} réservation${c.ignores > 1 ? 's' : ''} de ce compte n’${c.ignores > 1 ? 'ont' : 'a'} pu se rattacher à aucun contact : le lien Calendly n’est pas parti d’un bouton de Messaging Me, ou le contact n’est dans aucun espace branché${c.dernierIgnoreLe ? ` (dernière le ${date(c.dernierIgnoreLe)})` : ''}.`,
            `${c.ignores} booking${c.ignores > 1 ? 's' : ''} of this account could not be matched to any contact: the Calendly link did not go out in a Messaging Me button, or the contact is in no connected workspace${c.dernierIgnoreLe ? ` (last on ${date(c.dernierIgnoreLe)})` : ''}.`,
          )}
        </p>
      )}
      {!c.jetonRefuse && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-ink-700">{t('Relire l’historique :', 'Read the history again:')}</span>
          <select value={jours} disabled={enCours} onChange={(e) => setJours(Number(e.target.value))} className={inputClsAuto} data-testid="calendly-fenetre">
            {FENETRES_RELECTURE.map((n) => (
              <option key={n} value={n}>
                {n === 365 ? t('les douze derniers mois', 'the last twelve months') : t(`les ${n} derniers jours`, `the last ${n} days`)}
              </option>
            ))}
          </select>
          <Bouton type="button" taille="petite" variante="secondaire" disabled={enCours} onClick={() => onRelire(jours)} data-testid="calendly-relire">
            {t('Relire', 'Read again')}
          </Bouton>
        </div>
      )}
    </li>
  );
}

/**
 * Ce que les relances des invités sans RDV ont décidé sur sept jours, par état et par cause, puis celles à regarder (le
 * résumé que lit `get_calendly_state`). Rien quand aucune relance n'a rien décidé : la carte ne parle pas d'une
 * automation que l'espace n'a pas.
 */
function RelancesCalendly({ relances }: { relances: RelancesCalendlyVue }) {
  const t = useT();
  const { locale } = useLocale();
  const decisions = relances.parEtat.map((l) => decisionLisible(l, locale)).filter((x): x is string => x !== null);
  if (decisions.length === 0 && relances.aRegarder.length === 0) return null;
  const date = (iso: string): string => `${formatDate(iso, locale)} ${hourMin(iso, locale)}`;
  return (
    <div className="space-y-2 rounded-controle border border-ink-200 p-3" data-testid="calendly-relances">
      <p className="text-sm font-medium text-ink-900">{t('Relances des invités sans rendez-vous', 'Follow-ups of invitees without a meeting')}</p>
      <p className="text-sm text-ink-700" data-testid="calendly-relances-decisions">
        {decisions.length > 0
          ? `${t('Sur sept jours : ', 'Over seven days: ')}${decisions.join(' · ')}`
          : t('Aucune décision sur sept jours.', 'No decision over seven days.')}
      </p>
      {relances.aRegarder.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-ink-700">{t('À regarder', 'To look at')}</p>
          <ul className="space-y-1" data-testid="calendly-relances-a-regarder">
            {relances.aRegarder.map((r, i) => (
              <li key={i} className="text-xs text-ink-500" data-testid="calendly-relance-a-regarder">
                {/* Le nom et le numéro, de quoi le retrouver dans Contacts (qui n'ouvre pas une fiche par son adresse). */}
                <span className="font-medium text-ink-700">
                  {r.contactId
                    ? `${r.contactNom ?? t('Contact sans nom', 'Unnamed contact')}${r.contactNumero ? ` (${r.contactNumero})` : ''}`
                    : t('Contact inconnu', 'Unknown contact')}
                </span>
                {` · ${t(`« ${r.automationNom} »`, `“${r.automationNom}”`)} · ${etatARegarder(r.etat, r.motif, locale)} · ${t('échéance le', 'due on')} ${date(r.echeanceLe)}`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
